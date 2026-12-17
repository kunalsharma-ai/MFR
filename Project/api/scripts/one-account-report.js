// One person, one account: how many accounts already share an e-mail or a mobile number, and how many use a
// temporary inbox, in each brand and across brands. Read only, counts only: it never prints an e-mail, a number or
// an id, and changes nothing. Same script in the T2O, MFR and MHO backends (they share one database).
//
//   mongodb=<connection string> node scripts/one-account-report.js
//
// "same e-mail" ignores capitals, +tags and Gmail dots (app/utils/signupGuard.js); "same mobile" ignores spaces,
// "+", "00" and the trunk 0 after the country code. Staff accounts (admin roles) are left out.
import mongoose from "mongoose";
import { mailKey, phoneKey, disposableReason } from "../app/utils/signupGuard.js";

const STAFF = ["superadmin", "root", "admin", "agent"];

export function report(rows) {
    const brands = {};
    const byMail = new Map();
    const byPhone = new Map();
    const add = (map, key, origin) => {
        if (!key) return;
        const e = map.get(key) || { n: 0, origins: new Set() };
        e.n++;
        e.origins.add(origin);
        map.set(key, e);
    };
    let total = 0;
    for (const u of rows) {
        if (STAFF.includes(u.role)) continue;
        total++;
        const b = (brands[u.origin] ||= { accounts: 0, disposable: 0 });
        b.accounts++;
        if (u.mail && disposableReason(u.mail)) b.disposable++;
        add(byMail, mailKey(u.mail), u.origin);
        const pk = u.phone ? phoneKey(u.phone) : null;
        if (pk && pk.length >= 6) add(byPhone, pk, u.origin);
    }
    const summarise = (map) => {
        const groups = [...map.values()].filter((g) => g.n > 1);
        return {
            groups: groups.length,
            extraAccounts: groups.reduce((s, g) => s + g.n - 1, 0),
            sameBrandOnly: groups.filter((g) => g.origins.size === 1).length,
            acrossBrands: groups.filter((g) => g.origins.size > 1).length,
        };
    };
    return { total, brands, sameEmail: summarise(byMail), sameMobile: summarise(byPhone) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    if (!process.env.mongodb) {
        console.error("Usage: mongodb=<connection string> node scripts/one-account-report.js");
        process.exit(1);
    }
    await mongoose.connect(process.env.mongodb);
    const rows = await mongoose.connection.db
        .collection("User")
        .find({ isDeleted: { $ne: true } }, { projection: { mail: 1, phone: 1, origin: 1, role: 1 } })
        .toArray();
    const r = report(rows);
    console.log(`Accounts checked: ${r.total}`);
    for (const [origin, b] of Object.entries(r.brands)) console.log(`  ${origin}: ${b.accounts} accounts, ${b.disposable} with a temporary inbox`);
    for (const [label, s] of [["Same e-mail", r.sameEmail], ["Same mobile", r.sameMobile]])
        console.log(`${label}: ${s.groups} groups, ${s.extraAccounts} extra accounts (${s.sameBrandOnly} groups in one brand, ${s.acrossBrands} across brands)`);
    await mongoose.disconnect();
}
