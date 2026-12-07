import { api } from "./api.js";
import { createQuestionBatcher } from "./questionBatch.mjs";

// POST /api/v1/question for one name, sent together with the other names asked for at the same time (see questionBatch.mjs)
export const readQuestion = createQuestionBatcher((body) => api.post("/api/v1/question", body));
