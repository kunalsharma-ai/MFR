import express from "express";
import { Option as optionController } from "../../controller/index.js";
import { expressRoute, expressView, isAuthenticated, fsLogger, Mutate } from "../../utils/index.js"
import { requireAdmin } from "../../utils/access.js";
// Reading answer options is public. Creating, changing and deleting them is for admins only.

// "Pickup  Truck " and "pickup truck" are the same parent value
const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// the bank keeps question names trimmed and in lower case; a profile page may name one with capitals or a space (#157)
const qName = (n) => { const raw = String(n ?? ""); const tidy = raw.trim().toLowerCase(); return tidy === raw ? raw : [raw, tidy]; };
export function matchParent(options, asked) {
    const want = new Set(asked.map(norm));
    const loose = options.filter((o) => (o.parentValue || []).some((p) => want.has(norm(p))));
    if (loose.length) return loose;
    return options.filter((o) => !(o.parentValue || []).length);
}

const router = express.Router();
router
    .route('/')
    .get(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .post(
        isAuthenticated,
        expressRoute(
            async req => {
                // Read all entries matching filter
                let message = "";
                let filters=Object.fromEntries(Object.entries({ question: req.params.parent, ...req.body }).map(val=>{
                    if(val[1] instanceof Array)
                        return [val[0],{$in:val[1]}]
                    return val;
                }))
                
                let data = await optionController.list(filters)
                return { message, data };
            },
            optionController
        )
    )
    .put(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .patch(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
    .delete(async (req, res) => { res.json({ status: "success", message: "Not implemented" }) })
router
    .route('/:parent')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";
            // ?free=1: only the options that do not depend on the parent's answer. The member profile pages read a
            // follow-up question before its parent is answered and used to download the whole list (every city) to
            // keep those few; now the server filters (Dec 2026 performance audit).
            const free = req.query?.free === "1";
            let data = await optionController.readOptions({ question: qName(req.params.parent) }, { free })
            return { message, data };
        },
        optionController
    ))
    .post(expressRoute(
        async req => {
            // Read all entries matching filter
            let message = "";
            let data = await optionController.readOptions({ question: qName(req.params.parent), ...req.body })
            // Issue #157: a follow-up question showed nothing when no option names the parent's answer exactly. Two
            // things the question bank holds made that happen although the question has options:
            //   - the parent value is saved with other capitals or spaces than the answer ("Van" / "van ")
            //   - the options do not depend on the parent's answer at all (no parent value), the parent only decides
            //     whether the question is asked
            // Those options are now found too. An answer the bank has no follow-up options for still gets none.
            const asked = [].concat(req.body?.parentValue ?? []).filter((v) => typeof v === "string" || typeof v === "number");
            if (!data.length && asked.length && Object.keys(req.body || {}).every((k) => k === "parentValue")) {
                const all = await optionController.readOptions({ question: qName(req.params.parent) });
                data = matchParent(all, asked);
            }
            return { message, data };
        },
        optionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // Create new entry
            let message = "";
            let data = await optionController.create({ question: req.params.parent, ...req.body })
            console.log(data)
            return { message, data };
        },
        optionController
    ))
router
    .route('/:parent/:id')
    .get(expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await optionController.read(req.params.id);
            return { message, data };
        },
        optionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await optionController.update(req.params.id, req.body)
            return { message, data };
        },
        optionController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await optionController.delete(req.params.id)
            return { message, data };
        },
        optionController
    ))
export default router;