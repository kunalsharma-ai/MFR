import mongoose from "mongoose";
import { CrudController } from "../utils/index.js";
import { Profile as profileModel } from "../model/index.js";

// An answer that was cleared (saved as [] / null / "") is no answer: it neither counts as filled nor makes the questions
// under it applicable (Kunal, 30 Nov 2026: chained questions go when their parent question is hidden or emptied).
const ANSWERED = [
  { $ne: ["$answer", null] },
  { $ne: ["$answer", ""] },
  { $ne: ["$answer", []] },
  { $ne: ["$answer", [""]] },
  { $ne: ["$answer", [null]] },
];

// question types the forms show as a list of options (the console's names too, see web ps/questionTypes.js); a checkbox
// with no options is a single tick box and can be answered
const OPTION_TYPES = ["select", "multiselect", "radio", "select-single", "single-select", "dropdown", "select-multiple", "multi-select"];

// a question name as the bank keeps it (Question.name is trimmed and lower case); pages and answers can hold other spellings
const tidy = (expr) => ({ $toLower: { $trim: { input: { $toString: { $ifNull: [expr, ""] } } } } });
// the questions a member can be asked: switched on and not deleted (the same as POST /api/v1/question)
const ASKABLE = { isActive: { $ne: false }, isDeleted: { $ne: true } };

class ProfileController extends CrudController {
  
  // The stages that work out, for every question of every active profile, whether it applies to this member
  // (isApplicable) and whether the member answered it (isFilled). status() turns them into a % per profile; missing()
  // lists the questions that still keep one profile below 100 % (issue #146).
  completionStages() {
    const userID = this?.request?.user?._id?.toString();
    // One database holds every brand: profiles, questions and answers are read for this brand only.
    const origin = this?.request?.origin;
    const memberOid = mongoose.isValidObjectId(userID) ? new mongoose.Types.ObjectId(userID) : null;
    // Issue #165 (as turn2opinion): only the member's own segment. Consumer and Professional both have a "basic" profile
    // (and more slugs in common); grouped by slug, a Consumer's Basic also counted every Professional Basic question,
    // which that member is never asked, so it never reached 100 % and was never paid.
    const category = String(this?.request?.user?.category || "").trim().toLowerCase();
    return [

      {
        $match: {
          isActive: true,
          isDeleted: false,
          origin,
          ...(category ? { category } : {})
        }
      },

      // Issue #162: the questions this member's form could not show for this profile ("<slug>:<question>" marks)
      {
        $lookup: {
          from: "User",
          pipeline: [
            { $match: { _id: memberOid } },
            { $project: { _id: 0, profileNA: 1 } }
          ],
          as: "memberDoc"
        }
      },
      {
        $addFields: {
          naMarks: { $ifNull: [{ $arrayElemAt: ["$memberDoc.profileNA", 0] }, []] }
        }
      },
      // Issue #165: each page is [title, question, question...]; the title is not a question (turn2opinion #75), and the
      // names are read the way the bank keeps them (trimmed, lower case), as the profile form does
      {
        $addFields: {
          questionNames: {
            $map: {
              input: {
                $reduce: {
                  input: { $filter: { input: { $ifNull: ["$pages", []] }, as: "pg", cond: { $isArray: "$$pg" } } },
                  initialValue: [],
                  in: { $concatArrays: ["$$value", { $slice: ["$$this", 1, 100000] }] }
                }
              },
              as: "n",
              in: tidy("$$n")
            }
          }
        }
      },

      // Issue #165: only the questions the form can ask this member: switched on, not deleted, one copy per name (the copy
      // of the member's own segment first, as POST /api/v1/question answers). A deleted or switched-off question left on
      // a page, or a second copy of a name saved for another segment, kept the profile below 100 % for good.
      {
        $lookup: {
          from: "Question",
          let: { names: "$questionNames" },
          pipeline: [
            { $match: { origin, ...ASKABLE, $expr: { $in: ["$name", "$$names"] } } },
            { $addFields: { _own: { $cond: [{ $in: [category, { $cond: [{ $isArray: "$category" }, "$category", ["$category"]] }] }, 0, 1] } } },
            { $sort: { _own: 1, updatedAt: -1, _id: -1 } },
            { $group: { _id: "$name", doc: { $first: "$$ROOT" } } },
            { $replaceRoot: { newRoot: "$doc" } }
          ],
          as: "questions"
        }
      },

      { $unwind: "$questions" },

      {
        $lookup: {
          from: "Answer",
          let: { qName: "$questions.name" },
          pipeline: [
            {
              $match: {
                user: userID,
                origin,
                // an answer saved under a name with capitals or spaces still belongs to the question
                $expr: { $eq: [tidy("$question"), "$$qName"] }
              }
            },
            { $project: { _id: 0, answer: 1 } }
          ],
          as: "answerDoc"
        }
      },
      // Issue #160: an option question with no options in the question bank cannot be answered (the form does not show
      // it), so it does not count: it used to keep the profile below 100 % and the form said "Almost there" for good
      {
        $lookup: {
          from: "Option",
          let: { qName: "$questions.name" },
          pipeline: [
            { $match: { origin, isDeleted: { $ne: true }, isActive: { $ne: false }, $expr: { $eq: ["$question", "$$qName"] } } },
            { $limit: 1 },
            { $project: { _id: 1 } }
          ],
          as: "optionDoc"
        }
      },
      {
        $addFields: {
          answerable: {
            $or: [
              { $not: [{ $in: [{ $toLower: { $ifNull: ["$questions.type", ""] } }, OPTION_TYPES] }] },
              { $gt: [{ $size: "$optionDoc" }, 0] }
            ]
          }
        }
      },
      // Issue #142: the member's saved record for this question, and whether it holds an answer
      {
        $addFields: {
          hasRecord: { $gt: [{ $size: "$answerDoc" }, 0] },
          ansVal: { $arrayElemAt: ["$answerDoc.answer", 0] }
        }
      },
      {
        $addFields: {
          hasValue: {
            $and: [
              "$hasRecord",
              { $ne: ["$ansVal", null] },
              { $ne: ["$ansVal", ""] },
              { $ne: ["$ansVal", []] },
              { $ne: ["$ansVal", [""]] },
              { $ne: ["$ansVal", [null]] }
            ]
          }
        }
      },

      {
        $graphLookup: {
          from: "Question",
          startWith: "$questions.parent",
          connectFromField: "parent",
          connectToField: "name",
          // the same questions as above: a parent this member is never asked does not hold its follow-ups back
          restrictSearchWithMatch: { origin, ...ASKABLE },
          as: "parentChain"
        }
      },

      {
        $addFields: {
          parentNames: "$parentChain.name"
        }
      },

      {
        $lookup: {
          from: "Answer",
          pipeline: [
            { $match: { user: userID, origin, $expr: { $and: ANSWERED } } },
            { $project: { _id: 0, question: 1 } }
          ],
          as: "allUserAnswers"
        }
      },
      {
        $addFields: {
          answeredNames: { $map: { input: "$allUserAnswers.question", as: "n", in: tidy("$$n") } }
        }
      },

      {
        $addFields: {
          isApplicable: {
            $cond: [
              { $eq: ["$questions.parent", null] },
              true,
              {
                $setIsSubset: [
                  "$parentNames",
                  "$answeredNames"
                ]
              }
            ]
          }
        }
      },
      // Issue #142 (every profile stuck below 100 % after 30 Nov): since empty answers stopped counting (#126), a follow-up
      // question the form hid (its parent's answer offers it nothing, so it is saved empty) and an optional question left
      // blank kept a profile incomplete for good. Now:
      //   - an optional question (isRequired: false) counts only when it is answered; it never holds a profile back
      //   - a follow-up question (it has a parent) that was saved empty counts as done: the form hid it for that answer
      //   - a top-level required question still needs a real answer (an emptied one is no answer, as in #126)
      {
        $addFields: {
          isApplicable: {
            $and: [
              "$isApplicable",
              { $or: [{ $ne: ["$questions.isRequired", false] }, "$hasValue"] },
              { $or: ["$answerable", "$hasValue"] },
              { $or: [{ $not: [{ $in: [{ $concat: ["$slug", ":", "$questions.name"] }, "$naMarks"] }] }, "$hasValue"] }
            ]
          }
        }
      },
      {
        $addFields: {
          isFilled: {
            $and: [
              "$isApplicable",
              {
                $or: [
                  "$hasValue",
                  { $and: ["$hasRecord", { $gt: [{ $ifNull: ["$questions.parent", ""] }, ""] }] }
                ]
              }
            ]
          }
        }
      },
    ];
  }

  async status() {
    let temp = await profileModel.aggregate([
      ...this.completionStages(),
      {
        $group: {
          _id: "$slug",
          totalApplicable: {
            $sum: { $cond: ["$isApplicable", 1, 0] }
          },
          totalFilled: {
            $sum: { $cond: ["$isFilled", 1, 0] }
          },
          // Issue #165 (turn2opinion #72): how many of the profile's questions the member has a saved record for
          totalRecorded: {
            $sum: { $cond: ["$hasRecord", 1, 0] }
          }
        }
      },

      {
        $addFields: {
          completion: {
            $cond: [
              { $eq: ["$totalApplicable", 0] },
              // nothing in it applies to this member (every question optional and left blank, a follow-up of an answer
              // not given, or marked as not shown): complete once the member has saved it, 0 before that
              { $cond: [{ $gt: ["$totalRecorded", 0] }, 100, 0] },
              {
                $round: [
                  {
                    $multiply: [
                      { $divide: ["$totalFilled", "$totalApplicable"] },
                      100
                    ]
                  },
                  0
                ]
              }
            ]
          }
        }
      },

      {
        $project: {
          _id: 0,
          slug: "$_id",
          completion: 1
        }
      },
      {
        $group: {
          _id: null,
          data: {
            $push: {
              k: "$slug",
              v: "$completion"
            }
          }
        }
      },
      {
        $replaceRoot: {
          newRoot: { $arrayToObject: "$data" }
        }
      }
    ])
    // console.log({temp,user:this.request.user});
    // console.log(temp)
    // throw new Error("under development")
    if (temp instanceof Array && temp.length === 1) return temp[0];
    return temp;
  }

  // Issue #146: the questions of one profile that still keep it below 100 % for this member (applicable, not answered),
  // in the order the profile asks them. The profile form uses it to take the member back to them instead of
  // celebrating a profile the server does not count as complete (and so does not pay).
  async missing(slug) {
    const rows = await profileModel.aggregate([
      ...this.completionStages(),
      { $match: { slug: String(slug || ""), isApplicable: true, isFilled: false } },
      { $project: { _id: 0, name: "$questions.name", order: { $indexOfArray: ["$questionNames", "$questions.name"] } } },
      { $sort: { order: 1 } },
    ]);
    return [...new Set(rows.map((r) => r.name))];
  }
}

export default new ProfileController(profileModel);
