import express from "express";
import { Question as questionController, Option as optionController } from "../../controller/index.js";
import { expressRoute, expressView, isAuthenticated, fsLogger, Mutate } from "../../utils/index.js"
import { requireAdmin } from "../../utils/access.js";
// Reading questions is public (sign-up and profile pages). Creating, changing and deleting them is for admins only.

const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";

            optionController.request = req;
            let optionStatus = await optionController.summary();
            let data = Mutate(await questionController.list()).map(elm => {
                return {
                    ...elm,
                    count: optionStatus[elm.name] ?? 0
                }
            })
            return { message, data };
        },
        questionController
    ))
    .post(
        isAuthenticated,
        expressRoute(
            async req => {
                optionController.request = req;
                let message = "";
                const body = req.body && typeof req.body === "object" ? req.body : {};
                let data = Mutate(await questionController.list(
                    { ...body, category: req.user.category }
                ))
                // Issue #149: a profile or survey can ask a question whose segment list does not name the member's
                // segment (the super admin console lets a question be placed in any profile, and the same name can be
                // saved more than once). The member then got no question (or two copies, which the forms treat as
                // none) and the page showed nothing. The question the page asks is now always answered with one copy:
                // the member's own segment first, else the question as saved.
                const asked = typeof body.name === "string" ? [body.name] : Array.isArray(body.name?.$in) ? body.name.$in.filter((n) => typeof n === "string") : [];
                const have = new Set(data.map((q) => q.name));
                const missing = asked.filter((n) => !have.has(n));
                if (missing.length) {
                    const { category, ...rest } = body;
                    data = data.concat(Mutate(await questionController.list({ ...rest, name: { $in: missing } }, null, { updatedAt: -1 })));
                }
                const seen = new Set();
                data = data.filter((q) => (seen.has(q.name) ? false : seen.add(q.name)));

                return { message, data };
            },
            questionController
        ))
    .put(requireAdmin, expressRoute(
        async req => {
            // Create new entry
            let message = "";
            let data = await questionController.create(req.body);
            return { message, data };
        },
        questionController
    ))
router
    .route('/:id')
    .get(expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await questionController.read(req.params.id);
            return { message, data };
        },
        questionController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await questionController.update(req.params.id, req.body)
            return { message, data };
        },
        questionController
    ))
    .patch(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = await questionController.deleteParent(req.params.id)
            return { message, data };
        },
        questionController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await questionController.delete(req.params.id)
            return { message, data };
        },
        questionController
    ))
export default router;