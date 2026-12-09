import { useId, type ComponentProps, type ReactNode } from "react";
import { Field, FieldError, FieldLabel } from "./field";
import { Input } from "./input";
import { Textarea } from "./textarea";

export type StringField = {
  name: string;
  state: { value: string; meta: { errors: unknown[] } };
  handleBlur: () => void;
  handleChange: (value: string) => void;
};

type ControlProps = {
  id: string;
  name: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
};

type FormFieldProps = {
  field: Pick<StringField, "name" | "state">;
  label?: ReactNode;
  id?: string;
  descriptionId?: string;
  className?: string;
  labelClassName?: string;
};

export function FormField({ field, label, id, descriptionId, className, labelClassName, children }: FormFieldProps & {
  children: (props: ControlProps) => ReactNode;
}) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const errorId = controlId + "-error";
  const errors = field.state.meta.errors.flatMap((error) => typeof error === "string" ? [{ message: error }] : []);
  const invalid = errors.length > 0;

  return <Field data-invalid={invalid} className={className}>
    {label && <FieldLabel htmlFor={controlId} className={labelClassName}>{label}</FieldLabel>}
    {children({
      id: controlId,
      name: field.name,
      "aria-invalid": invalid,
      "aria-describedby": [descriptionId, invalid && errorId].filter(Boolean).join(" ") || undefined,
    })}
    <FieldError id={errorId} errors={errors} />
  </Field>;
}

type TextFieldProps<T> = FormFieldProps & {
  field: StringField;
  control?: Omit<T, keyof ControlProps | "value" | "onChange" | "onBlur">;
  description?: ReactNode;
};

export function FormInput({ field, control, description, ...props }: TextFieldProps<ComponentProps<typeof Input>>) {
  return <FormField field={field} {...props}>
    {(binding) => <>
      <Input {...control} {...binding} value={field.state.value} onBlur={field.handleBlur}
        onChange={(event) => field.handleChange(event.target.value)} />
      {description}
    </>}
  </FormField>;
}

export function FormTextarea({ field, control, ...props }: TextFieldProps<ComponentProps<typeof Textarea>>) {
  return <FormField field={field} {...props}>
    {(binding) => <Textarea {...control} {...binding} value={field.state.value} onBlur={field.handleBlur}
      onChange={(event) => field.handleChange(event.target.value)} />}
  </FormField>;
}
