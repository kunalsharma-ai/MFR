// GET /api/v1/admin/token and POST /api/v1/admin/token/renew (capability admin.token). See utils/appToken.js.
import { AdminError } from "./http.js";
import { describe, renew as renewToken, TokenRequestError } from "../utils/appToken.js";

// a signed call (shared secret) has no token to describe or renew
const needToken = (req) => {
    if (!req.tokenClaims) throw new AdminError("invalid", "Call with the panel token to read or renew it", 400);
};

export const info = (req) => {
    needToken(req);
    return describe(req);
};

export async function renew(req) {
    needToken(req);
    try {
        return await renewToken(req);
    } catch (e) {
        if (e instanceof TokenRequestError) throw new AdminError("invalid", e.message, 400);
        throw e;
    }
}
