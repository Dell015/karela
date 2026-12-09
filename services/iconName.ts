import type { Ionicons } from "@expo/vector-icons";

/** Any Ionicons icon name, checked by TypeScript (QA L2: no `as any` on icons). */
export type IoniconName = keyof (typeof Ionicons)["glyphMap"];
