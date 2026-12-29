// The SAM Network Terms a member agrees to at sign-up. A copy of SampConnect, packages/contracts/src/sam-terms.ts: the text is
// changed there, with a new version, and taken over here. The same file is used by the T2O, MFR and MHO backends.
export const SAM_TERMS_VERSION = "2026-12-29";
export const SAM_TERMS_TITLE = "SAM Network Terms and Conditions";
export const SAM_CONSENT_LABEL = "I have read and agree to the SAM Network Terms and Conditions.";
export const SAM_TERMS = [
    {
        id: "purpose",
        title: "What the network is for",
        points: [
            "SampConnect is a networking and communication service for registered members. You can use it to find people with similar interests or work, connect with them and write to them.",
            "It is part of your membership but separate from surveys. You never have to use it to take surveys or to earn and redeem rewards.",
        ],
    },
    {
        id: "how",
        title: "How it works",
        points: [
            "You open SampConnect from your dashboard with the account you already have. There is no second password.",
            "You see suggested people, search the network, send connection requests and write to people who accepted.",
            "Members under 18 get a limited version, only after a parent or guardian agreed. They are not in the network and cannot write to other members.",
        ],
    },
    {
        id: "profile",
        title: "Your profile: what is shown and how it is used",
        points: [
            "Your profile starts with your name, photo, city and country from your panel account. Everything else, such as a headline, skills or interests, is there only if you add it.",
            "Everyone on SampConnect can find your name and what you choose to show. You decide who sees each part.",
            "Your interests, skills, industry and place are used to suggest people to you, and you to them.",
            "Your email address, phone number, survey answers, rewards and anything about your health are never shown to other members and never used for suggestions. Which panel you belong to is not shown either.",
        ],
    },
    {
        id: "messages",
        title: "Connection requests and messages",
        points: [
            "Someone can write to you only after one of you sent a connection request and the other accepted it.",
            "Messages between members are text only. Photos, documents, voice notes and other files cannot be sent. You can send files only to your panel’s Support Team.",
            "You can decline a request, remove a connection, block a person or report them at any time.",
        ],
    },
    {
        id: "privacy",
        title: "Your privacy and your choices",
        points: [
            "In Settings you choose who can find you, who can send you requests and what you are notified about.",
            "Deactivate hides you from the network and stops new requests and messages. You can come back whenever you like.",
            "Delete removes your SampConnect profile, connections and activity for good. Messages you already sent stay with the people who received them, shown as from a deleted user.",
            "Neither changes your panel account, your surveys or your rewards.",
            "We keep the records the law asks us to keep, such as this agreement, complaints and support conversations, for as long as the law requires.",
        ],
    },
    {
        id: "conduct",
        title: "How we expect members to behave",
        points: [
            "Be respectful and honest. Use your own name and your own photo.",
            "No harassment, hate, threats, sexual content, scams, spam or selling. Do not ask others for money, passwords or medical details.",
            "Do not share other people’s private information, or anything confidential from a survey.",
            "We may remove content, or restrict or close the SampConnect account of someone who breaks these rules.",
        ],
    },
    {
        id: "complaints",
        title: "Complaints and the Grievance Officer",
        points: [
            "The Grievance Officer is Manish Arora, manish@frequentresearch.com.",
            "You can also send a complaint in SampConnect under Settings. You get a ticket number, a first answer within 24 hours and a solution within 7 days.",
        ],
    },
];
