export * as Page from "./page";

export { default as API, api, forgetReads } from "./api.js";
export { default as loadPDF } from "./loadPDF";
export { default as submitWithAjax } from "./submitWithAjax";
export { default as checkPasswordStrength } from "./checkPasswordStrength";
export { default as inputKeyboardShortcut } from "./inputKeyboardShortcut";
export { default as isAllowed } from "./isAllowed";
export { default as telemetry } from "./getSecurityInfo";
export { default as getCurrency } from "./getCurrency";
export { default as getOptions } from "./getOptions";
export {default as useCustomState} from "./useCustomState";
export {loadData} from "./loadData";

export function mutate(data) {
  return JSON.parse(JSON.stringify(data));
}
