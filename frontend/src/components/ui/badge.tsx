import { cva, type VariantProps } from "class-variance-authority"
import * as React from "react"

import { cn } from "../../lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold leading-[1.25] whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/12 text-primary",
        secondary: "border-transparent bg-secondary text-muted-foreground font-medium",
        outline: "border-border text-muted-foreground bg-secondary/50 font-medium",
        success: "border-transparent bg-success/12 text-success",
        destructive: "border-transparent bg-destructive/13 text-destructive",
        signal: "border-transparent bg-signal/13 text-signal",
        muted: "border-transparent bg-muted text-muted-foreground font-medium",
      },
    },
    defaultVariants: { variant: "default" },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
