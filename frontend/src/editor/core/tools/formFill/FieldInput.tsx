/**
 * FieldInput: Shared, self-subscribing form field input widget.
 *
 * Used by both FormFill (left panel) and FormFieldSidebar (right panel).
 * Each instance subscribes to its own field value via useFieldValue(),
 * so only the active widget re-renders when its value changes.
 */
import React, { useCallback, memo } from "react";
import {
  Autocomplete,
  PasswordInput,
  TextInput,
  Textarea,
  Checkbox,
  Radio,
  Select,
  MultiSelect,
  Stack,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useFieldValue } from "@editor/tools/formFill/FormFillContext";
import {
  decodeMultiValue,
  encodeMultiValue,
} from "@editor/tools/formFill/formValues";
import type { FormField } from "@editor/tools/formFill/types";
import { privateContentClassName } from "@editor/components/shared/privateContentClassName";

// Dropdowns portal out of the field container, and their options are the PDF's.
const PRIVATE_DROPDOWN = { classNames: { dropdown: privateContentClassName } };

function FieldInputInner({
  field,
  value,
  onValueChange,
}: {
  field: FormField;
  value: string;
  onValueChange: (fieldName: string, value: string) => void;
}) {
  const onChange = useCallback(
    (v: string) => onValueChange(field.name, v),
    [onValueChange, field.name],
  );
  const { t } = useTranslation();
  switch (field.type) {
    case "text":
      if (field.multiline) {
        return (
          <Textarea
            size="xs"
            value={value}
            onChange={(e) => onChange(e.currentTarget.value)}
            placeholder={
              field.tooltip ||
              `${t("formFill.placeholderEnter", "Enter")} ${field.label}`
            }
            disabled={field.readOnly}
            maxLength={field.maxLength ?? undefined}
            autosize
            minRows={2}
            maxRows={5}
            styles={{ input: { fontSize: "0.8125rem" } }}
          />
        );
      }
      if (field.password) {
        return (
          <PasswordInput
            size="xs"
            value={value}
            onChange={(e) => onChange(e.currentTarget.value)}
            disabled={field.readOnly}
            maxLength={field.maxLength ?? undefined}
            aria-label={field.label || field.name}
            styles={{ input: { fontSize: "0.8125rem" } }}
          />
        );
      }
      return (
        <TextInput
          size="xs"
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          placeholder={
            field.tooltip ||
            `${t("formFill.placeholderEnter", "Enter")} ${field.label}`
          }
          disabled={field.readOnly}
          maxLength={field.maxLength ?? undefined}
          styles={{ input: { fontSize: "0.8125rem" } }}
        />
      );

    case "checkbox": {
      const exportVal = field.widgets && field.widgets[0]?.exportValue;
      const isChecked = exportVal
        ? value === exportVal || value === "Yes"
        : !!value && value !== "Off";
      const onValue = exportVal || "Yes";
      return (
        <Checkbox
          size="xs"
          checked={isChecked}
          onChange={(e) => onChange(e.currentTarget.checked ? onValue : "Off")}
          label={field.label}
          disabled={field.readOnly}
        />
      );
    }

    case "combobox": {
      const comboData = (field.options || []).map((opt, idx) => ({
        value: opt,
        label: (field.displayOptions && field.displayOptions[idx]) || opt,
      }));
      if (field.editable) {
        return (
          <Autocomplete
            size="xs"
            data={field.options || []}
            value={value}
            onChange={onChange}
            disabled={field.readOnly}
            aria-label={field.label || field.name}
            aria-required={field.required}
            comboboxProps={PRIVATE_DROPDOWN}
            styles={{ input: { fontSize: "0.8125rem" } }}
          />
        );
      }
      return (
        <Select
          size="xs"
          data={comboData}
          value={value || null}
          onChange={(v) => onChange(v || "")}
          placeholder={`${t("formFill.placeholderSelect", "Select")} ${field.label}`}
          clearable
          searchable
          disabled={field.readOnly}
          aria-label={field.label || field.name}
          aria-required={field.required}
          comboboxProps={PRIVATE_DROPDOWN}
          styles={{ input: { fontSize: "0.8125rem" } }}
        />
      );
    }

    case "listbox": {
      const listData = (field.options || []).map((opt, idx) => ({
        value: opt,
        label: (field.displayOptions && field.displayOptions[idx]) || opt,
      }));
      if (field.multiSelect) {
        const selectedValues = decodeMultiValue(value);
        return (
          <MultiSelect
            size="xs"
            data={listData}
            value={selectedValues}
            onChange={(vals) => onChange(encodeMultiValue(vals))}
            placeholder={`${t("formFill.placeholderSelect", "Select")} ${field.label}`}
            searchable
            disabled={field.readOnly}
            aria-label={field.label || field.name}
            aria-required={field.required}
            comboboxProps={PRIVATE_DROPDOWN}
            styles={{ input: { fontSize: "0.8125rem" } }}
          />
        );
      }
      return (
        <Select
          size="xs"
          data={listData}
          value={value || null}
          onChange={(v) => onChange(v || "")}
          placeholder={`${t("formFill.placeholderSelect", "Select")} ${field.label}`}
          clearable
          searchable
          disabled={field.readOnly}
          aria-label={field.label || field.name}
          aria-required={field.required}
          comboboxProps={PRIVATE_DROPDOWN}
          styles={{ input: { fontSize: "0.8125rem" } }}
        />
      );
    }

    case "radio": {
      const radioOptions: { value: string; label: string }[] = [];
      if (field.widgets && field.widgets.length > 0) {
        for (let i = 0; i < field.widgets.length; i++) {
          const exportValue = field.widgets[i].exportValue ?? String(i);
          const label = (field.options && field.options[i]) || exportValue;
          radioOptions.push({ value: exportValue, label });
        }
      }
      return (
        <Radio.Group
          value={value}
          onChange={onChange}
          aria-label={field.label || field.name}
          aria-required={field.required}
        >
          <Stack gap={4} mt={4}>
            {radioOptions.map((opt) => (
              <Radio
                key={opt.value}
                size="xs"
                value={opt.value}
                label={opt.label}
                disabled={field.readOnly}
              />
            ))}
          </Stack>
        </Radio.Group>
      );
    }

    default:
      return (
        <TextInput
          size="xs"
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          disabled={field.readOnly}
          aria-label={field.label || field.name}
          aria-required={field.required}
          styles={{ input: { fontSize: "0.8125rem" } }}
        />
      );
  }
}

const FieldInputBase = memo(FieldInputInner);

/**
 * Self-subscribing FieldInput — reads its own value via useFieldValue.
 * Only re-renders when this specific field's value changes.
 */
export function FieldInput({
  field,
  onValueChange,
}: {
  field: FormField;
  onValueChange: (fieldName: string, value: string) => void;
}) {
  const value = useFieldValue(field.name);
  return (
    <FieldInputBase field={field} value={value} onValueChange={onValueChange} />
  );
}

export default FieldInput;
