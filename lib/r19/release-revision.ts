import "server-only";
import release from "@/content/r19/release.json";
import { previous } from "@/content/r19/cutover-compatibility.json";

/** The application is deployed before the atomic source switch. Match a whole
 * known revision; a digest from one revision cannot be paired with another. */
export function isServedR19Revision(
  corpusSha256: string,
  objectivesSha256: string,
) {
  return (
    (corpusSha256 === release.source_lock.corpus_sha256 &&
      objectivesSha256 === release.objectives_sha256) ||
    (corpusSha256 === previous.corpusSha256 &&
      objectivesSha256 === previous.objectivesSha256)
  );
}
