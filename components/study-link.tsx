import Link from "next/link";
import type { ComponentProps } from "react";

// Private lesson links otherwise prefetch authenticated requests for every
// visible topic, even though most readers will open only one of them.
export default function StudyLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} prefetch={false} />;
}
