import type { ComponentProps, FormEvent } from "react";

export function Form({ submit, ...props }: Omit<ComponentProps<"form">, "noValidate" | "onSubmit"> & {
  submit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}) {
  return <form {...props} noValidate onSubmit={(event) => {
    event.preventDefault();
    event.stopPropagation();
    void submit(event);
  }} />;
}
