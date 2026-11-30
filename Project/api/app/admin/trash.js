// Delete, restore and permanent delete of console content (MADP Archive, contract 1.3.0, capability admin.trash).
// A delete is soft: the record gets isDeleted (every admin and member query already skips those) and a `trash` note
// with when, who, why and whether it was active. Restore works for RESTORE_DAYS. Permanent delete removes the record
// for good, only once it is in the trash, and only by another admin than the one who deleted it (four eyes).
// Members have their own routes (members.js remove/undelete/purge) because they carry personal data.
import mongoose from "mongoose";
import { Audience, AdminMessage, HelpArticle, CatalogueItem, BonusOffer, PrizeDraw, Task, Story, Survey } from "../model/index.js";
import { AdminError } from "./http.js";

export const RESTORE_DAYS = 30;
const DAY = 864e5;

/** What can go to the trash, and what must be true first. Labels are the record's own title or name. */
export const KINDS = {
    audience: { model: Audience, label: (r) => r.name },
    survey: {
        model: Survey,
        label: (r) => r.name || r.slug,
        guard: (r) => (r.status === "active" ? "Pause or close the survey before deleting it" : null),
    },
    message: {
        model: AdminMessage,
        label: (r) => r.title,
        guard: (r) => (r.status === "sent" ? "A sent message stays on record; withdraw it instead" : null),
    },
    help: { model: HelpArticle, label: (r) => r.title || r.slug },
    reward: { model: CatalogueItem, label: (r) => r.title || r.key },
    offer: { model: BonusOffer, label: (r) => r.title },
    draw: {
        model: PrizeDraw,
        label: (r) => r.title || r.month,
        guard: (r) => (r.status === "drawn" ? "A draw with winners stays on record" : null),
    },
    task: { model: Task, label: (r) => r.title },
    story: { model: Story, label: (r) => r.title },
};

const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const oid = (v) => new mongoose.Types.ObjectId(String(v));
function kindOf(kind) {
    const k = KINDS[kind];
    if (!k) throw new AdminError("invalid_value", `kind is one of ${Object.keys(KINDS).join(", ")}`);
    return k;
}
function needReason(reason) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    return String(reason).trim().slice(0, 500);
}
async function load(k, origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const r = await k.model.collection.findOne({ _id: oid(id), origin });
    if (!r) throw new AdminError("not_found", "Not found", 404);
    return r;
}
const until = (at) => new Date(new Date(at).getTime() + RESTORE_DAYS * DAY);
const view = (kind, r) => ({
    kind,
    id: String(r._id),
    label: KINDS[kind].label(r) || String(r._id).slice(-6),
    deletedAt: r.trash?.at || null,
    restoreUntil: r.trash?.at ? until(r.trash.at) : null,
    deletedBy: r.trash?.by || null,
    reason: r.trash?.reason || null,
});

/** Everything in the trash for this brand, newest first (optionally one kind). */
export async function list(origin, { kind } = {}) {
    const kinds = kind ? [kind] : Object.keys(KINDS);
    kinds.forEach(kindOf);
    const rows = (
        await Promise.all(
            kinds.map(async (k) =>
                (await KINDS[k].model.collection.find({ origin, isDeleted: true, "trash.at": { $exists: true } }).sort({ "trash.at": -1 }).limit(200).toArray()).map((r) => view(k, r)),
            ),
        )
    ).flat();
    return rows.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)).slice(0, 500);
}

export async function remove(origin, kind, id, reason, actor = null) {
    const k = kindOf(kind);
    const why = needReason(reason);
    const r = await load(k, origin, id);
    if (r.isDeleted) throw new AdminError("already_deleted", "This is already deleted", 409);
    const refused = k.guard?.(r);
    if (refused) throw new AdminError("cannot_delete", refused, 409);
    const at = new Date();
    const u = await k.model.collection.updateOne(
        { _id: r._id, origin, isDeleted: { $ne: true } },
        { $set: { isDeleted: true, isActive: false, "deleted.At": at, trash: { at, by: actor ? String(actor).slice(0, 80) : null, reason: why, wasActive: r.isActive !== false } } },
    );
    if (!u.modifiedCount) throw new AdminError("conflict", "It changed just now. Reload and try again.", 409);
    return { before: { deleted: false }, after: { deleted: true, restoreUntil: until(at) }, label: k.label(r) || null };
}

export async function restore(origin, kind, id, reason) {
    const k = kindOf(kind);
    needReason(reason);
    const r = await load(k, origin, id);
    if (!r.isDeleted || !r.trash?.at) throw new AdminError("not_deleted", "This is not in the Archive", 409);
    if (Date.now() - new Date(r.trash.at).getTime() > RESTORE_DAYS * DAY)
        throw new AdminError("restore_window_over", `A delete can only be undone within ${RESTORE_DAYS} days`, 409);
    await k.model.collection.updateOne({ _id: r._id, origin }, { $set: { isDeleted: false, isActive: r.trash.wasActive !== false }, $unset: { trash: "", "deleted.At": "" } });
    return { before: { deleted: true }, after: { deleted: false }, label: k.label(r) || null };
}

export async function purge(origin, kind, id, reason, actor = null) {
    const k = kindOf(kind);
    needReason(reason);
    const r = await load(k, origin, id);
    if (!r.isDeleted || !r.trash?.at) throw new AdminError("not_deleted", "Delete it first; only items in the Archive can be removed for good", 409);
    if (actor && r.trash.by && String(actor) === String(r.trash.by))
        throw new AdminError("four_eyes", "A second admin must confirm a permanent delete", 409);
    const d = await k.model.collection.deleteOne({ _id: r._id, origin, isDeleted: true });
    if (!d.deletedCount) throw new AdminError("conflict", "It changed just now. Reload and try again.", 409);
    return { before: { deleted: true }, after: { purged: true }, label: k.label(r) || null };
}
