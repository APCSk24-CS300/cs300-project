import { redirect } from "next/navigation";

/**
 * The service-link management now lives on University Links (`/services`), so there is one navigation item. This old
 * address (bookmarks, the proxy rule that keeps non-administrators out of /admin/*) forwards there in the manage view.
 */
export default function AdminServiceLinksPage() {
  redirect("/services?manage=1");
}
