import type { ReactNode } from "react";

export function Disclosure({ inline, label, className, summaryClassName, children }: {
  inline?: boolean;
  label: string;
  className?: string;
  summaryClassName?: string;
  children: ReactNode;
}) {
  if (inline) return <section className={className}>
    <h4 className="font-medium">{label}</h4>
    {children}
  </section>;

  return <details className={className}>
    <summary className={summaryClassName}>{label}</summary>
    {children}
  </details>;
}
