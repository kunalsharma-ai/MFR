import { mongooseModel } from "../utils/index.js";

// Where this brand's member help desk sends tickets (MADP Panel API Contract 1.8.0, admin.support.link), one document
// per brand (origin). Written only by MADP, over the same panel token MADP uses for everything else, so nobody has to
// put MADP's address or a ticket key in the server's environment. No document = the old MADP_SUPPORT_* environment
// values, if any (member/helpdesk.js).
export default mongooseModel(
    "SupportLink",
    {
        madpUrl: { type: String, required: true, trim: true },
        panelCode: { type: String, required: true, trim: true },
        key: { type: String, required: true, select: false },
        actor: { type: String, trim: true },
    },
    [[{ origin: 1 }, { unique: true }]],
);
