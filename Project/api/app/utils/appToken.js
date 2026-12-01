// The token MADP calls with: its lifetime, and renewing it from MADP (MADP Panel API Contract 1.5.0, capability
// admin.token: GET /api/v1/admin/token and POST /api/v1/admin/token/renew).
//
// MADP should call with an integrated-app token (model/IntegratedApp.js, the admin "Integrated Applications" page).
// The owner picks its lifetime in MADP: 1 to 3650 days, or never. Renewing makes the app's next token; the old one
// keeps working for a short grace time (default 10 minutes) so MADP can save the new one first, then stops. Switching
// the app off on the Integrated Applications page still stops every token of the app at once, even one that never
// expires. Renewing with an admin's own sign-in token makes (or reuses) an app named after the label, "MADP" by
// default, so MADP moves off the 7-day sign-in token. The token itself is never stored.
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { IntegratedApp } from "../model/index.js";

export const MAX_DAYS = 3650;
export const MAX_GRACE_MINUTES = 1440;
const DAY = 86400000;

export class TokenRequestError extends Error {}

/** Checks a renew request: lifetimeDays 1-3650 or null (never), label up to 60 characters, grace 0-1440 minutes. */
export function parseRenew(body = {}) {
    const days = body.lifetimeDays;
    if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS))
        throw new TokenRequestError(`lifetimeDays must be a whole number from 1 to ${MAX_DAYS}, or null for never`);
    const label = body.label === undefined || body.label === null ? "MADP" : String(body.label).trim().slice(0, 60) || "MADP";
    const grace = body.previousEndsInMinutes === undefined ? 10 : body.previousEndsInMinutes;
    if (!(Number.isInteger(grace) && grace >= 0 && grace <= MAX_GRACE_MINUTES))
        throw new TokenRequestError(`previousEndsInMinutes must be a whole number from 0 to ${MAX_GRACE_MINUTES}`);
    return { lifetimeDays: days, label, previousEndsInMinutes: grace };
}

/** Signs an app token for one version of the app. No `exp` when lifetimeDays is null (never expires). */
export function signAppToken(app, version, lifetimeDays, now = new Date()) {
    const iat = Math.floor(now.getTime() / 1000);
    const claims = { _id: String(app._id), app: true, tv: version, name: app.name, origin: app.origin, role: "root", iat };
    const opts = { algorithm: "HS256", ...(lifetimeDays === null ? {} : { expiresIn: lifetimeDays * 86400 }) };
    return jwt.sign(claims, process.env.JWT_SECRET, opts);
}

/** The app accepts this token: its newest version, or the one before it while the grace time after a renew runs. */
export function versionAccepted(app, tv, now = new Date()) {
    const v = Number(tv);
    if (Number(app.tokenVersion || 0) === v) return true;
    return app.previousTokenVersion != null && Number(app.previousTokenVersion) === v &&
        app.previousTokenEndsAt != null && new Date(app.previousTokenEndsAt) > now;
}

const iso = (sec) => (typeof sec === "number" ? new Date(sec * 1000).toISOString() : null);

/** What MADP shows about the token it calls with. Never the token itself. */
export function describe(req) {
    const c = req.tokenClaims || {};
    const app = req.appClient;
    if (!app) return { kind: "sign_in", app: null, issuedAt: iso(c.iat), expiresAt: iso(c.exp), lifetimeDays: null, endsAt: null };
    const old = Number(app.tokenVersion || 0) !== Number(c.tv);
    return {
        kind: "app",
        app: app.name,
        issuedAt: iso(c.iat),
        expiresAt: iso(c.exp),
        lifetimeDays: old ? null : (app.tokenLifetimeDays ?? null),
        // set while this token is the old one after a renew: it stops at this time
        endsAt: old && app.previousTokenEndsAt ? new Date(app.previousTokenEndsAt).toISOString() : null,
    };
}

/**
 * Renews the calling token with the lifetime MADP sends. An app token renews its own app (the old token ends after
 * the grace time; an old token in its own grace time can't renew again). An admin's sign-in token makes or reuses the
 * app named `label` and gets its first token; the sign-in token itself just runs out after its own 7 days.
 */
export async function renew(req, now = new Date()) {
    const r = parseRenew(req.body || {});
    const c = req.tokenClaims || {};
    const origin = req.adminOrigin || req.origin;
    let app, previous;
    if (req.appClient) {
        app = await IntegratedApp.findOne({ _id: req.appClient._id, origin }).select("+isActive");
        if (!app || app.isActive === false) throw new TokenRequestError("This app is switched off");
        if (Number(app.tokenVersion || 0) !== Number(c.tv))
            throw new TokenRequestError("This token was already renewed; use the newer one");
        const endsAt = new Date(now.getTime() + r.previousEndsInMinutes * 60000);
        app.previousTokenVersion = app.tokenVersion || 0;
        app.previousTokenEndsAt = endsAt;
        previous = { kind: "app", endsAt: endsAt.toISOString() };
    } else {
        app = await IntegratedApp.findOne({ origin, name: r.label, isDeleted: { $ne: true } }).select("+isActive");
        if (app && app.isActive === false) throw new TokenRequestError(`The app "${r.label}" is switched off on Integrated Applications`);
        if (!app) app = new IntegratedApp({ name: r.label, origin, created: { By: mongoose.isValidObjectId(String(req.user?._id)) ? req.user._id : undefined } });
        // a sign-in renew starts the app afresh: any token of it in use elsewhere stops now
        app.previousTokenVersion = null;
        app.previousTokenEndsAt = null;
        previous = { kind: "sign_in", endsAt: iso(c.exp) };
    }
    app.tokenVersion = Number(app.tokenVersion || 0) + 1;
    app.tokenIssuedAt = now;
    app.tokenIssuedBy = req.appClient || !mongoose.isValidObjectId(String(req.user?._id)) ? null : req.user._id;
    app.tokenLifetimeDays = r.lifetimeDays;
    app.tokenExpiresAt = r.lifetimeDays === null ? null : new Date(now.getTime() + r.lifetimeDays * DAY);
    await app.save();
    const token = signAppToken(app, app.tokenVersion, r.lifetimeDays, now);
    return {
        token,
        kind: "app",
        app: app.name,
        issuedAt: now.toISOString(),
        expiresAt: app.tokenExpiresAt ? app.tokenExpiresAt.toISOString() : null,
        lifetimeDays: r.lifetimeDays,
        previous,
    };
}
