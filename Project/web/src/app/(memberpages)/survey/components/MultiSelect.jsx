"use client";
import React from "react";
import { Page } from "@/util";
// one field straight from its file: the "@/components" barrel put the data table, date picker and the rest into
// every page that uses this field (Dec 2026 performance audit)
import FormSelect from "@/components/Form/Select";
const Form = { Select: FormSelect };
import { Grid } from "@mui/material";
import TextElement from "./Text";
export default function MultiSelectElement({
  question,
  form,
  options,
  disabled,
}) {
  const [describe, setDescribe] = React.useState("");
  const isQuestionDisabled = disabled || !(question.isEditable ?? true);
  const errors = form?.formState?.errors;
  const value = form.watch(question.name);
  function onChange(e, v) {
    let tempDescribe = v.find((opt) => opt?.describeLabel !== "");
    if (tempDescribe) setDescribe(tempDescribe.describeLabel);
    else setDescribe("");
    question?.children.map((child) => {
      form.setValue(child, null);
    });
  }

  if (!options || options?.length === 0) return <></>;
  return (
    <>
      <Grid
        size={{ xs: 12, md: Number(question?.size) }}
        alignSelf="flex-end"
        sx={{
          px: 2,
          py: 1,
        }}
      >
        <Page.Text
          sx={{
            fontWeight: 600,
            mb: 0.5,
            color: (theme) => theme.palette.cardtext.main,
          }}
        >
          {question.label}{" "}
          {question.required && (
            <span style={{ color: "red", fontWeight: 600 }}>*</span>
          )}
        </Page.Text>
        <Form.Select
          {...form.register(question.name)}
          control={form.control}
          watch={form.watch}
          multiple={true}
          isDisabled={isQuestionDisabled}
          maxSelections={question?.maxSelections}
          options={options.map((opt) => {
            if (typeof opt === "string")
              return {
                label: opt,
                value: opt,
              };
            return {
              label: opt.label,
              value: opt.value,
              img: opt.img,
              isExclusive: opt.isExclusive,
              requiredDescribe: opt.describeLabel !== "",
              describeLabel: opt.describeLabel,
            };
          })}
          parent={question.parent}
          validations={{
            required: question.required ? "This field is required" : false,
          }}
          errors={errors?.[question.name]}
          sx={{
            "& .MuiOutlinedInput-notchedOutline legend": {
              width: 0,
              visibilty: "hidden",
            },
            ...(isQuestionDisabled && {
              "& .MuiOutlinedInput-root": {
                bgcolor: "#eee",
              },
            }),
          }}
          onChange={onChange}
          hasOthers={question.hasOthers}
          hasNone={question.hasNone}
          hasSkip={question.hasSkip}
        />
      </Grid>
      {!["", null, undefined].includes(describe) && (
        <TextElement
          form={form}
          question={{
            label: describe,
            name: `${question.name}_specify`,
            type: "text",
            isEditable: true,
            size: question.size,
          }}
        />
      )}
    </>
  );
}
