// The SampConnect Terms a member agrees to at sign-up. A copy of SampConnect, packages/contracts/src/sam-terms.ts: the text is
// changed there, with a new version, and taken over here. The same file is used by the T2O, MFR and MHO backends.
export const SAM_TERMS_VERSION = "2027-01-03";
export const SAM_TERMS_TITLE = "SampConnect Terms and Conditions";
export const SAM_CONSENT_LABEL = "I have read and agree to the SampConnect Terms and Conditions.";
export const SAM_TERMS = [
    {
        id: "purpose",
        title: "What the network is for",
        points: [
            "SampConnect is a networking and communication service for registered members. You can use it to find people with similar interests or work, connect with them, write to them, and post or find jobs.",
            "It is part of your membership but separate from surveys. You never have to use it to take surveys or to earn and redeem rewards.",
        ],
    },
    {
        id: "how",
        title: "How it works",
        points: [
            "You open SampConnect from your dashboard with the account you already have. There is no second password.",
            "You see suggested people, search the network, send connection requests and write to people who accepted.",
            "SampConnect is for adults. Where it is opened for members under 18, they get a small version only after a parent or guardian agreed. They are not in the network and cannot write to other members.",
        ],
    },
    {
        id: "profile",
        title: "Your profile: what is shown and how it is used",
        points: [
            "Your profile starts with your name, photo, city and country from your panel account.",
            "The other basic details you gave your panel, such as your birthday, contact details, education and work, are copied into My Profile when you join, so you do not type them again. Only you see them, until you open a line to others yourself. You can change them there.",
            "If you are a member as a business or healthcare professional, your career details, such as your job title, company, department, industry, speciality and experience, are shown to everyone on SampConnect from the start, and people can find you by them. You can hide or change each of them in My Profile at any time. The career details of all other members stay hidden until they open them.",
            "Everything else, such as a headline, skills or interests, is there only if you add it.",
            "Everyone on SampConnect can find your name and what you choose to show. You decide who sees each part.",
            "Your interests, skills, industry and place are used to suggest people to you, and you to them.",
            "A blue tick means that a member’s Work, Social and Spare time profile is complete. It is not a check of who somebody is.",
            "A job title or profession on a profile is what the member says about themselves, unless it is marked as checked.",
            "Your email addresses, also the one from work, your phone number, birthday and home address can be opened to your accepted connections at most, and only by you. They are never open to everyone.",
            "If you care for somebody or live with a condition, this is shown only if you say yes to it yourself, and you can take it back at any time.",
            "Your survey answers and your survey rewards are never copied to SampConnect, and neither are your health answers. Which panel you belong to is not shown to other members.",
        ],
    },
    {
        id: "messages",
        title: "Connection requests, messages and status",
        points: [
            "Someone can send you a message only after one of you sent a connection request and the other accepted it. A request may carry a greeting that the sender picked from our ready-made list; their own words reach you only after you accept. Following somebody opens no chat. The only exception is a job you applied for, see Jobs.",
            "Messages between members are words, stickers, greeting cards, polls and games. Photos, documents, voice notes and other files cannot be sent, and there are no calls. You can send files only to your panel’s Support Team.",
            "You may share links, phone numbers, email addresses and social media accounts. We check links before they are delivered. A link that is known to be dangerous is taken out of the message, the rest of the message is still sent, and both sides see that a link was removed. For websites we don’t know, we show the real address and ask before it opens.",
            "No check finds every bad link, so never share a password or a one-time code with anybody. You can report a link you don’t trust, and tell us if a link was removed by mistake.",
            "You can post a status for 24 hours: words, a photo or a short video. A private status is shown to your accepted connections only, a public one to everyone who uses SampConnect. Private is chosen unless you change it. Photos and videos are checked automatically, and a status that is reported can be hidden or removed.",
            "LIVE NOW shows who is online. While you use SampConnect, and for up to 30 minutes after you leave, every adult member can see your name, photo and what your profile shows to everyone there, whether you are connected or not, and the name of the game you are in. Where you are, who you write to and what you write is never shown. In LIVE NOW you can hide yourself, choose to be seen by your connections only, or appear offline, at any time. Being there opens no chat: people you don’t know can only send you a connection request.",
            "You can decline a request, remove a connection, block a person or report them at any time.",
        ],
    },
    {
        id: "jobs",
        title: "Jobs, applications and comments",
        points: [
            "Adult members can post a job and apply for one. Members under 18 do not see this section.",
            "Jobs are posted by members, not by us. We do not check every job or the person who posts it, we do not take part in the hiring, and we promise neither a job nor an applicant. Check for yourself before you agree to anything.",
            "If you post a job, it must be real, lawful and described honestly. Do not ask applicants for money, bank details, passwords or health details, and do not turn anybody away because of their gender, religion, caste, disability or anything else the law protects.",
            "To apply, you answer the questions of that job in a form. Your application is seen only by the person who posted that job. They may use it only for that job and may not pass it on. You can take an application back; your answers are then deleted.",
            "Nobody can add a CV or any other document to a job or an application. Leave out what is not needed, such as identity numbers and health details, and apply only when you trust the job.",
            "If you post a job for a company, you must be allowed to speak for it. The logo comes from the company’s own website or from you, and it must be one you may use. A company is marked as verified only when our team checked it.",
            "The person who posted a job can keep private notes about an application and invite you to an interview. An interview is a day, a time and words; it is agreed between the two of you.",
            "After you applied, you and the person who posted the job can write to each other about that job, in text only. This does not make you connections.",
            "Comments under a job are text only and seen by everybody who sees the job. A phone number or email address you write in a comment can be read by everybody who sees the job.",
            "If your status says that you are looking for work, we may tell you about new jobs that fit your profile. You can switch this off in Settings.",
            "Everybody who sees a job also sees how many people applied, never who. You can report a job or a comment. Simple rules mark a job that asks for money or identity papers, and our team may look at a job before others see it. We may take it down and tell the person who posted it why.",
        ],
    },
    {
        id: "community-posts",
        title: "Community Posts",
        points: [
            "Community Posts are written by us: news, pictures, videos and links for our communities, such as consumers, professionals, caregivers and patients. Members cannot post there or add files.",
            "Every adult member can read the posts of every community. Members under 18 do not see this section.",
            "You choose which communities you follow. We never show other members which ones you follow or were told about. In the communities about health and care you hear about new posts only if you follow them yourself.",
            "Reactions are shown as numbers only. Comments are text only, show your name and photo, and can be read by everybody in this section. Do not write about your own or anybody else’s health if you want to keep it private.",
            "You can share a post with your connections inside SampConnect. We may remove a comment, close the comments or delete a post at any time.",
            "Posts are information, not medical, legal or financial advice. Links in a post lead to other websites, which have their own terms.",
        ],
    },
    {
        id: "rewards",
        title: "SampCoins and rewards in SampConnect",
        points: [
            "SampCoin (SC) is the new name of your points: one point is one SampCoin, and your balance stays as it was. You earn SampCoins in SampConnect with games, streaks, Brain Arena and other activities. You can use them only inside SampConnect: for a new look, a streak freeze, and for the rewards shown in Rewards & Benefits while it is open. SampCoins have no cash value. They cannot be withdrawn, sold, sent to somebody else or turned into money. Survey rewards are separate.",
            "This applies to everything in SampConnect that gives SampCoins, now and later: games, streaks, challenges, badges, learning, events and invitations.",
            "Rewards & Benefits shows what SampCoins can be used for: for example vouchers and offers of partners. What is there, what it costs and in which countries it is open can change. A reward is yours once it is shown as ready. If we cannot deliver it, your SampCoins come back.",
            "Scratch cards and wheels show the chance of every result before you play. They are open only for adults, and only where the law allows them.",
            "One person, one account. We can check or stop a reward, and take back SampCoins, when they were earned with more than one account, with a program, or by cheating.",
            "A voucher follows the terms of the brand that issues it. For some offers we receive a commission from the partner; that is said beside the offer.",
            "Rewards for completed surveys are separate. They stay on your panel and follow the panel’s own reward rules.",
        ],
    },
    {
        id: "privacy",
        title: "Your privacy and your choices",
        points: [
            "In Settings you choose who can find you, who can send you requests and what you are notified about.",
            "Deactivate hides you from the network and stops new requests and messages. You can come back whenever you like.",
            "Delete removes your SampConnect profile, connections, activity, jobs, companies and applications for good. Messages you already sent stay with the people who received them, shown as from a deleted user.",
            "Neither changes your panel account, your surveys or your rewards.",
            "We keep the records the law asks us to keep, such as this agreement, complaints and support conversations, for as long as the law requires.",
        ],
    },
    {
        id: "conduct",
        title: "How we expect members to behave",
        points: [
            "Be respectful and honest. Use your own name and your own photo, and claim only the work and training you really have.",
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
