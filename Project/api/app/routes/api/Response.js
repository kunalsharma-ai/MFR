import express from "express";
import { Response as responseController, Reward as rewardController } from "../../controller/index.js";
import { Mutate, expressRoute, expressView, isAuthenticated, fsLogger } from "../../utils/index.js"
import { requireMember, requireAdmin } from "../../utils/access.js";
import { Profile } from "../../model/index.js";
import { isPrimaryProfile } from "../../member/profilePoints.js";
import { settleProfiles } from "../../member/profileCredit.js";
Date.prototype.resetTime = function (type = "start") {
    if (type === "end") {
        this.setHours(23);
        this.setMinutes(59);
        this.setSeconds(59);
    } else {
        this.setHours(0);
        this.setMinutes(0);
        this.setSeconds(0);
    }
}
const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";
            let data = await responseController.list({ user: req.user._id })
            return { message, data };
        },
        responseController
    ))
    .post(expressRoute(
        async req => {
            let message = "";
            const { dateRange } = req.body;
            let filters = {}
            if (Boolean(dateRange) && Boolean(dateRange instanceof Array) && dateRange.length === 2) {
                const start = new Date(dateRange[0]);
                const end = new Date(dateRange[1]);
                start.resetTime("start");
                end.resetTime("end");
                filters = {
                    ...filters,
                    createdAt: {
                        $gte: start,
                        $lte: end
                    }
                }
            }
            // Issue #150: a profile completed a moment ago is paid before the history is read, so the history, Recent
            // rewards and the points ledger always list the same completions (settled once per member, never twice)
            await settleProfiles(req);
            let data = Mutate(await responseController.list({ ...filters, user: req.user._id }, null, { createdAt: -1 }))
            // Completed profiles have no survey response: each paid one is a completed row, so survey history lists it.
            // Profile surveys (answered from a survey card on the Surveys page) since 30 Nov 2026; issue #150 (1 Dec
            // 2026) asks for every completed profile, so the primary ones (Basic, Educational, Professional,
            // Financial) are listed too, tagged "primary". A profile done in the old survey runner already has its own row.
            rewardController.request = req;
            // Issue #154: only a COMPLETED response stands for a profile (the ledger's rule): a started or dropped one used to
            // hide the paid profile from the history, so Activity missed a completion Recent rewards and the points showed
            const slugOfRow = (r) => String(r?.survey?.slug || "").toLowerCase();
            const have = new Set(data.filter((r) => r?.status === "complete").map(slugOfRow));
            const primary = new Set((await Profile.find({ origin: req.origin, isDeleted: { $ne: true } }).select("slug isPrimary").lean())
                .filter(isPrimaryProfile).map((p) => String(p.slug).toLowerCase()));
            const inRange = (d) => !filters.createdAt || (d >= filters.createdAt.$gte && d <= filters.createdAt.$lte);
            const profileRows = (await rewardController.mine())
                .filter((r) => {
                    const slug = String(r.key).replace(/^profile:/, "").toLowerCase();
                    return r.category === "profile" && !have.has(slug) && inRange(new Date(r.createdAt));
                })
                .map((r) => ({
                    _id: r._id,
                    user: req.user._id,
                    survey: { name: r.name, slug: String(r.key).replace(/^profile:/, "") },
                    timeline: { start: r.createdAt, end: r.createdAt },
                    status: "complete",
                    source: "profile",
                    primary: primary.has(String(r.key).replace(/^profile:/, "").toLowerCase()),
                    points: Number(r.points) || 0,
                    loi: null,
                    createdAt: r.createdAt,
                    updatedAt: r.createdAt
                }));
            // ...and an unfinished response to a profile that is now complete and paid is not listed next to it
            const done = new Set(profileRows.map((r) => String(r.survey.slug).toLowerCase()));
            data = data.filter((r) => r?.status === "complete" || !done.has(slugOfRow(r)));
            data = [...profileRows, ...data].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            return { message, data };
        },
        responseController
    ))
    .put(expressRoute(
        async req => {
            // Create new entry
            throw new Error("under development")
            let message = "";
            let data = await responseController.create(req.body);
            return { message, data };
        },
        responseController
    ))
router
    .route('/:id')
    // A member may read only their own response; admins may read any. Changing or deleting a response is admin only:
    // points are summed from completed responses, so a member editing one could give themselves points.
    .get(requireMember, expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await responseController.read(req.params.id);
            if (!req.isAdmin && String(data?.user?._id || data?.user || "") !== String(req.user._id)) {
                throw new Error("Response not found");
            }
            return { message, data };
        },
        responseController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await responseController.update(req.params.id, req.body)
            return { message, data };
        },
        responseController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await responseController.delete(req.params.id)
            return { message, data };
        },
        responseController
    ))
export default router;