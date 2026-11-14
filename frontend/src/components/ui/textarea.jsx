import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[60px] w-full rounded-xl border border-[#E0D4BF] bg-[#FFFDF8] px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:border-[#B58A3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A3A]/25 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-white/5 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />
  );
})
Textarea.displayName = "Textarea"

export { Textarea }
