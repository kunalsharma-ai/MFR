// Reads the public link of a post, reel, video or story (member/socialRewards.js). Answers the tidy link and a key that is
// the same for every way of writing the link of one post, so the same post can't be sent twice. The same file is used by
// the T2O, MFR and MHO backends.
export const PLATFORMS = ["instagram", "facebook", "youtube", "linkedin", "x"];
const HOSTS = {
    instagram: ["instagram.com", "instagr.am"],
    facebook: ["facebook.com", "fb.com", "fb.watch"],
    youtube: ["youtube.com", "youtu.be"],
    linkedin: ["linkedin.com"],
    x: ["x.com", "twitter.com"],
};

/** "Twitter" is saved as the page's name on the older follow cards. */
export const platformOf = (v) => {
    const p = String(v ?? "").trim().toLowerCase();
    return p === "twitter" || p === "x (twitter)" ? "x" : p;
};

function parse(value) {
    let u;
    try { u = new URL(String(value ?? "").trim()); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    return { u, host: u.hostname.toLowerCase().replace(/^(www|m|mobile|web|music)\./, "") };
}

/** Whether a link is on the platform's own site (the official accounts MADP saves). */
export function onPlatform(platform, value) {
    const p = parse(value);
    return Boolean(p && p.u.protocol === "https:" && (HOSTS[platform] || []).some((h) => p.host === h || p.host.endsWith(`.${h}`)));
}

/** { url, key } of one post on the platform, or null when the link is not one post (a profile, the home page, another site). */
export function readLink(platform, value) {
    if (String(value ?? "").length > 500) return null;
    const p = parse(value);
    if (!p || !(HOSTS[platform] || []).some((h) => p.host === h || p.host.endsWith(`.${h}`))) return null;
    const { u, host } = p;
    const path = u.pathname.replace(/\/+$/, "");
    const id = (re, s = path) => re.exec(s)?.[1] || "";
    if (platform === "instagram") {
        const story = id(/^\/stories\/[^/]+\/(\d+)$/);
        if (story) return { url: `https://www.instagram.com${path}/`, key: `instagram:story:${story}` };
        const m = /^(?:\/[^/]+)?\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})$/.exec(path);
        return m ? { url: `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/`, key: `instagram:${m[2]}` } : null;
    }
    if (platform === "youtube") {
        const post = id(/^\/post\/([A-Za-z0-9_-]{10,})$/);
        if (post) return { url: `https://www.youtube.com/post/${post}`, key: `youtube:post:${post}` };
        const v = host === "youtu.be" ? id(/^\/([A-Za-z0-9_-]{11})$/) : path === "/watch" ? id(/^([A-Za-z0-9_-]{11})$/, u.searchParams.get("v") || "") : id(/^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})$/);
        return v ? { url: `https://www.youtube.com/watch?v=${v}`, key: `youtube:${v}` } : null;
    }
    if (platform === "x") {
        const m = /^\/([A-Za-z0-9_]{1,20}|i\/web)\/status\/(\d{5,})/.exec(path);
        return m ? { url: `https://x.com/${m[1]}/status/${m[2]}`, key: `x:${m[2]}` } : null;
    }
    if (platform === "linkedin") {
        if (!/^\/(posts|feed\/update|pulse|video)\/./.test(path)) return null;
        const n = id(/(\d{15,})/, decodeURIComponent(path.replace(/%(?![0-9a-f]{2})/gi, "")));
        return { url: `https://www.linkedin.com${path}/`, key: `linkedin:${n || path.toLowerCase()}` };
    }
    if (platform === "facebook") {
        if (host === "fb.watch") return path.length > 3 ? { url: `https://fb.watch${path}/`, key: `facebook:w:${path.slice(1)}` } : null;
        const q = u.searchParams;
        const fbid = q.get("v") || q.get("story_fbid") || q.get("fbid") || "";
        if (/^\/(watch|story\.php|permalink\.php|photo(\.php)?|video\.php)$/.test(path)) {
            if (!/^[A-Za-z0-9]{5,}$/.test(fbid)) return null;
            const keep = new URLSearchParams(["v", "story_fbid", "fbid", "id"].filter((k) => q.get(k)).map((k) => [k, q.get(k)]));
            return { url: `https://www.facebook.com${path}?${keep}`, key: `facebook:${fbid}` };
        }
        const m = /\/(?:reel|posts|videos|permalink|stories|photos)\/(?:[^/]+\/)*([A-Za-z0-9_=-]{5,})$/.exec(path) || /^\/share\/(?:[a-z]\/)?([A-Za-z0-9_-]{5,})$/.exec(path);
        return m ? { url: `https://www.facebook.com${path}/`, key: `facebook:${m[1]}` } : null;
    }
    return null;
}

/** The member's own account name as they typed it (a name, @name or profile link), and a key to compare it with. */
export function readHandle(platform, value) {
    let s = String(value ?? "").trim();
    if (!s || s.length > 200) return null;
    if (/^https?:/i.test(s)) {
        if (!onPlatform(platform, s.replace(/^http:/i, "https:"))) return null;
        const path = decodeSafe(new URL(s).pathname).replace(/\/+$/, "").replace(/^\/(in|company|channel|c|user)\//, "/");
        s = path.replace(/^\//, "");
        if (!s) return null;
    }
    const key = s.replace(/^@/, "").toLowerCase().replace(/\s+/g, " ");
    return key ? { handle: s, key } : null;
}
const decodeSafe = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
