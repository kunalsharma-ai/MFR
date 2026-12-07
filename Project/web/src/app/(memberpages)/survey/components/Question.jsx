"use client";
import { api } from "@/util";
import { readQuestion } from "@/util/questions";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Page } from "@/util";
// one field straight from its file: the "@/components" barrel put the data table, date picker and the rest into
// every page that uses this field (Dec 2026 performance audit)
import FormDate from "@/components/Form/Date";
const Form = { Date: FormDate };

import { FormControl, Grid } from "@mui/material";
import CheckboxElement from "./Checkbox";
import TextElement from "./Text";
import PhoneElement from "./Phone";
import SelectElement from "./Select";
import MultiSelectElement from "./MultiSelect";
import { typeOf } from "@/app/(memberpages)/member/(member pages)/profiles/ps/questionTypes";
export default function Question({ que, user, form, disabled, onQuestionStateChange }) {
  if (que === "alternate-phone-whatsapp") return <></>;
  const question = useQuery({
    queryKey: ["question", que],
    queryFn: async () => {
      // sent together with the form's other questions in one request (Dec 2026 performance audit)
      const resp = await readQuestion(que);
      if (resp.status === "error") throw new Error(resp.message);
      // Issue #149: two copies of one question used to count as none; the console's type names are read as ours
      if (resp.data instanceof Array && resp.data.length >= 1) {
        const q = resp.data.find((x) => x?.name === que) || resp.data[0];
        return q && q.type !== undefined ? { ...q, type: typeOf(q.type) } : q;
      }
      return {};
    },
    enabled: Boolean(que),
  });
  return question.isLoading ? (
    <></>
  ) : question.isError ? (
    <></>
  ) : Boolean(question.data) ? (
    <Que question={question.data} form={form} disabled={disabled} onQuestionStateChange={onQuestionStateChange} />
  ) : (
    <></>
  );
}
function Que({ question, form, disabled, onQuestionStateChange }) {
  if (!question || !question.name) return <></>;

  const isQuestionDisabled =
  disabled || !(question.isEditable ?? true);
  React.useEffect(() => {
    onQuestionStateChange?.(
      question.name,
      !isQuestionDisabled
    );
  }, [question.name, isQuestionDisabled, onQuestionStateChange,]);

  const parentValue = question.parent ? form.watch(question.parent) : null;
  const { data: options, isLoading } = useQuery({
    queryKey: [
      hasOption(question.type) ? "option" : "validation",
      question?.name,
      parentValue,
      question?.parent,
    ],
    queryFn: async ({ queryKey }) => {
      const [endpoint, name, parentValue, parent] = queryKey;
      const method = typeof parent === "undefined" ? "get" : "post";
      if (
        ![null, undefined, ""].includes(parent) &&
        [null, "", [], undefined].includes(parentValue)
      )
        return [];
      let resp =
        method === "get"
          ? await api[method](`/api/v1/${endpoint}/${name}`)
          : await api[method](`/api/v1/${endpoint}/${name}`, {
              parentValue,
            });
      return resp?.data ?? [];
    },
    enabled: !Boolean(question.parent) || Boolean(parentValue),
  });
  // Chained questions (Kunal, 30 Nov 2026): a question whose parent question is hidden or empty, or whose parent's answer
  // offers it no options, is hidden and its old answer is cleared. That empties it for the questions under it too, so the
  // whole chain goes, and the save sends it empty (the server then clears the answers under it).
  const isBlank = (v) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
  const parentEmpty = Boolean(question.parent) && isBlank(parentValue);
  const noOptions = Boolean(question.parent) && !isLoading && hasOption(question.type) && question.type !== "checkbox" && Array.isArray(options) && options.length === 0;
  const chainHidden = parentEmpty || noOptions;
  React.useEffect(() => {
    if (chainHidden && !isBlank(form.getValues(question.name))) form.setValue(question.name, null);
  }, [chainHidden]); // eslint-disable-line react-hooks/exhaustive-deps
  if (chainHidden) return <></>;
  if (isLoading) return <></>;
  // todo: automobile22 is not rendering properly
  switch (question.type) {
    case "checkbox":
      return (
        <CheckboxElement
          disabled={disabled}
          form={form}
          options={options}
          question={question}
        />
      );

    case "radio":
      return (
        <SelectElement
          disabled={disabled}
          form={form}
          question={question}
          options={options}
        />
      );

    case "text":
    case "textarea":
    case "number":
    case "email":
    case "zipcode":
    case "url":
      let pattern = Boolean(options?.pattern)
        ? new RegExp(options.pattern)
        : null;
      return (
        <TextElement
          disabled={disabled}
          form={form}
          question={question}
          pattern={pattern}
        />
      );

    case "phone":
      return (
        <PhoneElement disabled={disabled} form={form} question={question} />
      );

    case "select":
      return (
        <SelectElement
          disabled={disabled}
          form={form}
          question={question}
          options={options}
        />
      );

    case "multiselect":
      return (
        <MultiSelectElement
          disabled={disabled}
          form={form}
          question={question}
          options={options}
        />
      );

    case "date":
      return (
        <DateElement disabled={disabled} form={form} question={question} />
      );
      break;
    default:
      console.log({
        name: question.name,
        parent: question.parent,
        [question.type]: options,
      });
      return <>Under development </>;
      break;
  }
}

function hasOption(questionType) {
  return ["select", "multiselect", "checkbox", "radio"].includes(questionType);
}
function DateElement({ question, form, disabled }) {
  const isQuestionDisabled = disabled || !(question.isEditable ?? true);
  const errors = form?.formState?.errors;
  const value = form.watch(question.name);
  return (
    <Grid
      size={{ xs: 12, md: Number(question?.size) }}
      alignSelf="flex-end"
      sx={{
        px: 2,
        py: 1,
      }}
    >
      <FormControl fullWidth required={question.required}>
        <Page.Text
          sx={{
            fontWeight: 600,
            mb: 0.5,
            ccolor: (theme) => theme.palette.cardtext.main,
          }}
        >
          {question.label}{" "}
          {question.required && (
            <span style={{ color: "red", fontWeight: 600 }}>*</span>
          )}
        </Page.Text>
        <Grid size={12}>
          <Form.Date
            {...form.register(question.name)}
            control={form.control}
            disabled={isQuestionDisabled}
            validations={{
              required: question.required ? "This field is required" : false,
            }}
            dateRange={question.dateRange}
            errors={errors?.[question.name]}
          />
        </Grid>
      </FormControl>
    </Grid>
  );
}
