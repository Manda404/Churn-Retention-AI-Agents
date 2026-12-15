import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-btn px-4 text-[15px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-action font-semibold text-surface hover:bg-action-hover",
        dark: "bg-ink font-semibold text-surface hover:bg-ink/85",
        outline: "border border-line-strong bg-transparent text-action hover:bg-surface",
        ghost: "text-muted hover:bg-line/60 hover:text-ink",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, ...props }, ref) => (
  <button className={cn(buttonVariants({ variant, className }))} ref={ref} {...props} />
));
Button.displayName = "Button";

export { Button };
