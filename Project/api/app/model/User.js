import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";
import { startScoreFor } from "../utils/qualityStart.js";
import dns from "dns";
import bcrypt from "bcryptjs";
import { promisify } from "util"
import { parsePhoneNumberFromString } from "libphonenumber-js"
import { mailKey, phoneKey } from "../utils/signupGuard.js";


const resolveMx = promisify(dns.resolveMx)

export default mongooseModel(
    "User",
    {
        respondentID: {
            type: String
        },
        qualityScore: {
            type: Number,
            default: 100,
            min: [0, "Minimum score should not go below zero"],
            max: [200, "Quality score cannot exceed 200"]
        },
        // the items (completed profiles, surveys) that already added their +1 to the score (member/profileCredit.js)
        qualityCredited: { type: [String], default: undefined, select: false },
        // Issue #162: profile questions the member's form could not show (no options, hidden), keyed "<slug>:<question>".
        // Profile completion does not wait for them; a real answer to one still counts.
        profileNA: { type: [String], default: undefined, select: false },
        category: {
            type: String,
            required: [true, "Please select your category"],
            default: "b2c"
        },
        name: {
            salutation: {
                type: String,
                trim: true,
                enum: ["Mr.", "Ms.", "Mrs.", "Dr.", "Prof.", "Mx."]
            },
            first: {
                type: String,
                trim: true,
                required: [true, "Firstname is required"]
            },
            middle: {
                type: String,
                trim: true,
                default: ""
            },
            last: {
                type: String,
                trim: true,
                // optional for Teen Panel members (the teen form asks for it but does not require it)
                required: [function () { return !String(this.category || "").includes("minor"); }, "Lastname is required"]
            }
        },
        // issue #199: a member may change their own name once (My Account); the date locks it, the history keeps
        // the names it had before
        nameChangedAt: { type: Date, default: null },
        nameHistory: {
            type: [{ _id: false, first: String, middle: String, last: String, changedAt: Date }],
            default: undefined,
            select: false,
        },
        // issue #218: a member may change their own mobile number once (My Account); same idea as the name
        phoneChangedAt: { type: Date, default: null },
        phoneHistory: {
            type: [{ _id: false, phone: String, changedAt: Date }],
            default: undefined,
            select: false,
        },
        gender: {
            type: String,
            enum: ["Male", "Female", "Other"],
            required: [true, "Gender is required"]
        },
        dob: {
            type: Date,
            required: [true, "Date of birth is required"],
            validate: {
                validator: function (value) {
                    if (!value || isNaN(new Date(value).getTime())) return false;
                    const today = new Date();
                    const age = (today - new Date(value)) / (1000 * 60 * 60 * 24 * 365.25);
                    return age >= 13 && age <= 120;
                },
                message: "Date of birth must result in age between 13 and 120 years"
            }
        },
        mail: {
            type: String,
            required: [true, "Email is required"],
            // unique: [true, "You are already registered."],
            lowercase: true,
            trim: true,
            match: [
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                "Please enter a valid email address",
            ],
            validate: {
                validator: async function (email) {
                    // Extract domain
                    const domain = email.split("@")[1];
                    if (!domain) return false;
                    try {
                        const records = await resolveMx(domain);
                        return records && records.length > 0; // has MX record
                    } catch (err) {
                        return false; // domain has no MX record or not resolvable
                    }
                },
                message: "Please type correct email address.",
            },
        },
        phone: {
            type: String,
            // unique: [true, "Phone number is already in use by another user"],
            trim: true,
            validate: {
                validator: function (v) {
                    if (!v) return false;
                    const phoneNumber = parsePhoneNumberFromString(`+${v}`);
                    return phoneNumber ? phoneNumber.isValid() : false;
                },
                message: props => `${props.value} is not a valid phone number`
            },
            set: function (v) {
                const phoneNumber = parsePhoneNumberFromString(v);
                return phoneNumber ? phoneNumber.format("E.164") : v;
            }
        },
        timezone: {
            type: String,
            required: [true, "Timezone required"]
        },
        address: [{
            tag: {
                type: String,
                trim: true,
                required: [true, "Define tag for address"]
            },
            house: {
                type: String,
                trim: true,
                lowercase: true,
            },
            street: {
                type: String,
                trim: true,
                lowercase: true,
            },
            city: {
                type: String,
                trim: true,
                lowercase: true,
            },
            state: {
                type: String,
                trim: true,
                lowercase: true,
            },
            country: {
                type: String,
                trim: true,
                lowercase: true,
            },
            zipcode: {
                type: String,
                trim: true,
                lowercase: true,
            },
            gps: {
                type: {
                    type: String,
                    enum: ["Point"],
                    default: "Point"
                },
                coordinates: {
                    type: [Number],
                    default: [0, 0]
                }
            }
        }],
        isVerified: {
            email: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            phone: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            video: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
            inPersonVisit: {
                type: String,
                enum: ["unverified", "verified", "rejected"],
                default: "unverified"
            },
        },
        // the kind of device and the system the member last used (member/device.js): nothing else about it is kept
        device: { kind: { type: String }, os: { type: String }, at: { type: Date } },
        profilePicture: {
            type: String,
            default: null
        },
        notification: [
            {
                channel: { type: String, required: true },
                category: [{
                    type: String
                }],
                identity: {
                    type: String,
                    required: true
                }
            }
        ],
        referredBy: {
            type: String,
            required: false,
            default: null,
            select: false
        },
        consent: {
            canShareVideo: { type: Boolean, default: false },
            canShareGPS: { type: Boolean, default: false },
            canAcceptPushNotification: { type: Boolean, default: false },
        },
        password: { type: String, select: false },
        // one-way hashes of the sign-up IP and device, only for duplicate checks (app/utils/fingerprint.js)
        signupFingerprint: {
            type: { ipHash: String, deviceHash: String, at: Date },
            default: undefined,
            select: false,
        },
        origin: {
            type: String,
            required: true,
        },
        terms: [{ type: String }],
        // when the terms were accepted: the box on the sign-up form, and the member terms on the consent page
        termsAcceptance: {
            signupAt: Date,
            signupVersion: String,
            acceptedAt: Date,
        },
        socials: [
            {
                channel: { type: String, required: true },
                account: { type: String }
            }
        ],
        role: {
            type: String,
            default: "respondent",
            lowercase: true,
            trim: true,
            enum: ["respondent", "administrator", "root"],
            select: false
        },
        paymentMethod: {
            method: {
                type: String,
                default: ""
            },
            details: {}
        },
        parent: {
            email: {
                type: String,
                lowercase: true,
                trim: true,
                match: [
                    /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    "Please enter a valid email address",
                ],
                validate: {
                    validator: async function (email) {
                        // Extract domain
                        const domain = email.split("@")[1];
                        if (!domain) return false;
                        try {
                            const records = await resolveMx(domain);
                            return records && records.length > 0; // has MX record
                        } catch (err) {
                            return false; // domain has no MX record or not resolvable
                        }
                    },
                    message: "Please type correct email address.",
                },
            },
            name: {
                salutation: {
                    type: String,
                    trim: true,
                    enum: ["Mr.", "Ms.", "Mrs.", "Dr.", "Prof.", "Mx."]
                },
                first: {
                    type: String,
                    trim: true
                },
                middle: {
                    type: String,
                    trim: true
                },
                last: {
                    type: String,
                    trim: true
                }
            },
            relation: {
                type: String,
                trim: true,
                lowercase: true,
                enum: ["father", "mother", "legal_guardian"]
            },
            dob: { type: Date },
            gender: { type: String, trim: true },
            phone: { type: String, trim: true },
            consent: {
                type: Boolean,
                default: null
            },
            consentAt: { type: Date },
            consentVersion: { type: String, trim: true }
        },
        // Teen Panel: "consent_pending" until the parent or guardian agrees, then "active". Existing members stay "active".
        registrationStatus: {
            type: String,
            trim: true,
            default: "active"
        },
        // Super admin console (Members module). Suspended and banned members cannot sign in or use the member API.
        // Archived members (no activity in six months) keep their points and answers and can sign in again.
        // Deleted members (soft delete from MADP) cannot sign in and are hidden; MADP can restore them within 30 days
        // (admin/members.js remove/undelete). Nothing is erased: deletedFrom keeps the status to restore.
        memberStatus: {
            type: String,
            enum: ["active", "suspended", "banned", "archived", "closed", "deleted"],
            default: "active"
        },
        deletedAt: { type: Date },
        deletedFrom: { type: String, trim: true },
        deletedBy: { type: String, trim: true },
        statusReason: { type: String, trim: true },
        statusChangedAt: { type: Date },
        archivedAt: { type: Date },
        lastActivityAt: { type: Date },
        profileCheckedAt: { type: Date },
        // Teen turning 18 (spec module 13): "turning_adult" from the birthday until the member accepts adult terms
        // ("moved") or 60 days pass ("closed"). notifiedAt is the 30-day notice. See teen/adult.js.
        adultMove: {
            stage: { type: String, enum: ["turning_adult", "moved", "closed"] },
            notifiedAt: Date,
            since: Date,
            deadline: Date,
            acceptedAt: Date,
            segment: { type: String, enum: ["b2c", "b2b"] },
            termsVersion: String,
            by: String,
            closedAt: Date
        },
        // Marketing e-mail consent ("Send me news and offers"). Unset means never asked: treat it as no.
        // Only an explicit tick grants it; nothing opts existing members in. Teens can't opt in.
        marketingOptIn: {
            granted: { type: Boolean },
            at: { type: Date },
            source: { type: String, enum: ["signup", "profile", "admin"] },
            wording: { type: String, trim: true }
        },
        // Every change to marketingOptIn, newest last (proof of consent). Capped in engagement/marketing.js.
        marketingOptInHistory: [{
            _id: false,
            granted: Boolean,
            at: Date,
            source: { type: String, enum: ["signup", "profile", "admin"] },
            wording: String,
            by: String
        }],
        // The e-mail and mobile as one person (utils/signupGuard.js: "+tags" and Gmail dots dropped, phone with its
        // country code and without the trunk 0). Kept up to date on every save; used only to refuse a second account.
        mailKey: { type: String, select: false },
        phoneKey: { type: String, select: false }

    },
    [
        [
            {
                mail: 1,
                origin: 1
            },
            {
                unique: true
            }
        ],
        // changed-since feed for MADP (routes/api/Changes.js, issue #128)
        [{ origin: 1, updatedAt: 1, _id: 1 }],
        // DB CPU (4 Dec 2026): the referral cards count and list a member's referrals; without it each read scanned every member
        [{ referredBy: 1, origin: 1 }],
        // one person, one account: looked up in every brand at sign-up and on a change of e-mail or mobile
        [{ mailKey: 1 }],
        [{ phoneKey: 1 }]
    ],
    {
        pre: {
            // a new member starts at the brand's starting quality score when MADP set one (engagement/qualitySettings.js)
            validate: function () {
                if (this.isNew || this.isModified("mail") || this.mailKey === undefined) this.mailKey = mailKey(this.mail) || undefined;
                if (this.isNew || this.isModified("phone") || this.phoneKey === undefined) this.phoneKey = phoneKey(this.phone) || undefined;
                if (!this.isNew || this.qualityScore !== 100) return;
                const start = startScoreFor(this.origin);
                if (start !== null && start !== 100) this.qualityScore = start;
            }
        },
        virtuals: {
            fullName: function () {
                return [this.name.salutation, this.name.first, this.name.middle, this.name.last]
                    .filter(Boolean)
                    .join(" ");
            },
            age: function () {
                if (!this.dob) return null;
                const today = new Date();
                const dob = new Date(this.dob);
                let temp = {
                    years: today.getFullYear() - dob.getFullYear(),
                    month: today.getMonth() - dob.getMonth(),
                    day: today.getMonth() - dob.getMonth()
                }
                if (temp.day < 0) { temp.month = temp.month - 1; temp.day += 30; }
                if (temp.month < 0) { temp.years = temp.years - 1; temp.month += 12; }
                return temp;
            }
        },
        method: {
            verifyPassword: async function (password) {
                const user = await this.constructor.findById(this._id).select("+password");
                if (!user.password) throw new Error("Account is inactive");
                return await bcrypt.compare(password, user.password)
            },
            setPassword: async function (password) {
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(password, 10);
                await this.save();
                return this;
            },
            resetPassword: async function (admin, password) {
                if (!admin || !admin.category || !["admin", "superadmin", "root"].includes(admin.category)) throw new Error("Permission denined");
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(password, 10);
                await this.save();
                return this;
            },
            changePassword: async function (currentPassword, newPassword) {
                const user = await this.constructor.findById(this._id).select("+password");
                if (!(await bcrypt.compare(currentPassword, user.password))) throw new Error("Current password invalid. Check your password and try again.");
                this.isVerified.email = "verified";
                this.password = await bcrypt.hash(newPassword, 10);
                await this.save();
                return this;
            },
            changeRole: async function (newRole = "respondent") {
                this.role = newRole;
                await this.save();
                return this;
            }
        }
    }
)