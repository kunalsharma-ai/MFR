import fs from "fs"

import { CrudController, fsLogger, Mutate } from "../utils/index.js";
import { Option as modelOption } from "../model/index.js";
import { epoch } from "../utils/cacheEpoch.js";
const SUMMARY_MS = 60 * 1000;
const summaryCache = new Map();
// Member reads of one question's options (GET/POST /api/v1/option/:name). Plain objects (lean) instead of full mongoose
// documents: the bank has ~300k options (city alone ~129k), and building documents for a long list cost seconds of CPU.
// Short lists are kept for 5 minutes per brand + question, dropped as soon as any option is saved (cacheEpoch).
const READ_MS = 5 * 60 * 1000;
const READ_CACHE_MAX_ROWS = 3000;   // a list longer than this (cities) is never kept in memory
const READ_CACHE_MAX_KEYS = 500;
const readCache = new Map();
// options that do not depend on the parent question's answer (no parentValue)
export const FREE_OF_PARENT = { $or: [{ parentValue: { $exists: false } }, { parentValue: { $size: 0 } }, { parentValue: null }] };

class Option extends CrudController {
    fixUserIssue() {
        super.request = {
            ...this.request,
            user: {
                _id: null
            }
        }
    }
    constructor(model) {
        let instance = super(model)
            instance.request={
            origin:"mho.sampledge.duckdns.org",
            user:{
            }
        }
    
        // this.loadDefaults();
        return instance;
    }
    async loadDefaults() {
        let files=fs.readdirSync("/data/options");
        for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
            const file = `/data/options/${files[fileIndex]}`;
            let data = JSON.parse(fs.readFileSync(file, "utf-8"))
            console.log({
                file,
                data:data.length
            })
            for (let index = 0; index < data.length; index++) {
                try {
                    await super.create(data[index]);
                } catch (error) {
                    console.log(index,"unable to add,"+error.message)
                }
            }
            console.log(`Loaded.`)
        }
        console.log(files);
        return;
        
    }
    async list(q = {}, populateFields = null, sort = {}, project = "+sortOrder") {
        let query=Object.fromEntries(Object.entries(q).map(fltr=>{
            if(fltr[1] instanceof Array){
                return [
                    fltr[0],
                    {$in:fltr[1]}
                ]
            }
            return fltr;
        }))

        // console.log({query})
        return await super.list(query, populateFields, sort, project)
    }
    async create(data) {
        let item = await super.list(data);
        if (item.length !== 0) throw new Error(`Survey ${data.name} already exists`);
        this.fixUserIssue();
        return await super.create(data)
    }
    async update(id, data) {
        this.fixUserIssue();
        return await super.update(id, data);
    }
    async read(id) {
        return await super.read(id)
    }
    async delete(id) {
        this.fixUserIssue();
        return await super.delete(id);
    }
    // Lean read for the member pages. `query` is the same filter list() takes; `free` keeps only the options that do not
    // depend on a parent answer (a follow-up question read before its parent is answered).
    async readOptions(q = {}, { free = false } = {}) {
        const origin = this.request?.origin;
        const query = Object.fromEntries(Object.entries(q).map(([k, v]) => (v instanceof Array ? [k, { $in: v }] : [k, v])));
        const filter = { isActive: true, isDeleted: false, ...query, origin };
        if (free) Object.assign(filter, FREE_OF_PARENT);
        const key = JSON.stringify([origin, query, free]);
        const hit = readCache.get(key);
        if (hit && hit.epoch === epoch("Option") && Date.now() - hit.at < READ_MS) return hit.data;
        const seen = epoch("Option");
        const rows = await modelOption.find(filter).select("+sortOrder").sort({ sortOrder: -1 }).lean();
        // the documents' JSON carried an `id` (virtual); kept so callers see the same fields
        const data = rows.map((r) => ({ ...r, _id: String(r._id), id: String(r._id) }));
        if (seen === epoch("Option") && data.length <= READ_CACHE_MAX_ROWS) {
            if (readCache.size >= READ_CACHE_MAX_KEYS) readCache.delete(readCache.keys().next().value);
            readCache.set(key, { at: Date.now(), epoch: seen, data });
        }
        return data;
    }
    // option count per question (GET /api/v1/question, which is public). It groups the whole option bank, so the answer is
    // kept for a minute per brand and dropped as soon as an option is saved here (DB CPU, 4 Dec 2026).
    async summary(){
        const origin = this.request?.origin;
        const hit = summaryCache.get(origin);
        if (hit && hit.epoch === epoch("Option") && Date.now() - hit.at < SUMMARY_MS) return hit.data;
        const seen = epoch("Option");
        let temp=Mutate(await modelOption.aggregate([
            { $match: { origin } },
            {
                $group:{
                    _id:"$question",
                    count:{
                        $sum:1
                    }
                }
            }
        ])).reduce((a,c)=>{
            a[c._id]=c.count;
            return a;
        },{})
        if (seen === epoch("Option")) summaryCache.set(origin, { at: Date.now(), epoch: seen, data: temp });
        return temp;
    }
}


export default new Option(modelOption);
