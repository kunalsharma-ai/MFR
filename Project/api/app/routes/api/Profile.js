import express from "express";
import { Profile as profileController } from "../../controller/index.js";
import { Mutate, expressRoute, expressView, isAuthenticated, fsLogger, getMailer, sendMail, Token } from "../../utils/index.js"
import { requireAdmin } from "../../utils/access.js";
import { profilePoints } from "../../member/profilePoints.js";
import { aboutYouState } from "../../member/aboutYou.js";

const router = express.Router();
router
    .route('/')
    .get(expressRoute(
        async req => {
            // Read all entries
            let message = "";
            let data = await profileController.list()
            return { message, data };
        },
        profileController
    ))
    
    .post(isAuthenticated, expressRoute(
        async req => {
            // Read all entries matching filter
            let message = "";
            let status = await profileController.status();
            let data = Mutate(await profileController.list(req.body,null,{sortOrder:1,_id:1},"+sortOrder"))
            for (let index = 0; index < data.length; index++) {
                let profile = data[index];
                profile["status"] = status[profile.slug] ?? -1;
                profile["points"] = profilePoints(profile); // what completing it pays (member/profilePoints.js)
            }
            // The member screen lists the profiles flagged isPrimary on Profiles and the rest as survey cards. Where no
            // profile is flagged yet (set-primary.mjs not run on this database), send the About You profiles the server
            // locks with as the primary ones, so the screen and the lock always agree (Teens included).
            if (data.length && !data.some(p => p.isPrimary === true) && req.user?.category
                && String(req.body?.category || req.user.category).toLowerCase() === String(req.user.category).toLowerCase()) {
                const state = await aboutYouState(req);
                for (const p of data) p.isPrimary = state.isAboutYou(p.slug);
            }
            // throw new Error("it works")
            return { message, data };
        },
        profileController
    ))
    // profiles are the question bank: creating, editing and deleting them is for admins only
    .put(requireAdmin, expressRoute(
        async req => {
            let data = await profileController.create(req.body)
            return {
                message: "It works well",
                data
            }
        },
        profileController
    ))
    .patch(expressRoute(
        async req => {
            return {
                message: "It works well",
                data: []
            }
        },
        profileController
    ))


router
    .route('/:id')
    .get(isAuthenticated, expressRoute(
        async req => {
            // read single entry
            let message = "";
            let data = await profileController.read(req.params.id)
            return { message, data };
        },
        profileController
    ))
    .post(expressRoute(
        async req => {
            // read single entry
            let message = ""
            let otp = []
            return { message, data: {} };
        },
        profileController
    ))
    .put(requireAdmin, expressRoute(
        async req => {
            // update single entry
            let message = "Updated";
            let data = await profileController.update(req.params.id, req.body)
            return { message, data };
        },
        profileController
    ))
    .patch(expressRoute(
        async req => {
            // update single entry
            let message = "";
            let data = []
            return { message, data };
        },
        profileController
    ))
    .delete(requireAdmin, expressRoute(
        async req => {
            // delete single entry
            let message = "";
            let data = await profileController.delete(req.params.id)
            return { message, data };
        },
        profileController
    ))
export default router;