import * as React from "react"

import { cn } from "../../lib/utils"

function Avatar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Avatar }
