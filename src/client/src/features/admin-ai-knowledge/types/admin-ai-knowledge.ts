/** AI knowledge documents (specs/003 FR-037, T076): the shapes `/admin/ai/knowledge` takes and returns (camelCase admin envelope). */

/** The document types the server accepts (UPLOAD_SOURCE_TYPES in AdminAiKnowledgeService). */
export const KNOWLEDGE_TYPES = ["procedure", "faq", "hosting_rule", "venue_list"] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const KNOWLEDGE_AUDIENCES = ["public", "student", "manager"] as const;
export type KnowledgeAudience = (typeof KNOWLEDGE_AUDIENCES)[number];

/** One active source in the list: a document and how many pieces it was split into. */
export interface KnowledgeSource {
  sourceType: string;
  sourceId: string;
  /** First line of the first piece (the title the document was uploaded with), at most 200 characters. */
  title: string;
  audience: string;
  chunks: number;
  /** Pieces with text that tries to instruct the assistant: kept, never used in answers (FR-038). */
  flaggedChunks: number;
  facultyIds: string[] | null;
  validUntil: string | null;
  updatedAt: string;
}

export interface KnowledgeUpload {
  sourceType: KnowledgeType;
  sourceId: string;
  title: string;
  contentMd: string;
  audience: KnowledgeAudience;
  facultyIds: string[] | null;
  validUntil: string | null;
  reason: string;
}

export interface KnowledgeUploadResult {
  sourceId: string;
  chunks: number;
  flaggedChunks: number;
}

export interface KnowledgeFilters {
  sourceType: KnowledgeType | "";
  flaggedOnly: boolean;
}

/** The server's limits (AdminAiKnowledgeService): the same checks run here first. */
export const KNOWLEDGE_MAX_BYTES = 200 * 1024;
export const KNOWLEDGE_TITLE_MAX = 200;
export const KNOWLEDGE_REASON_MAX = 500;
export const KNOWLEDGE_MAX_FACULTIES = 50;
export const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,99}$/;
export const FACULTY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
/** File types read as text into the form. The server takes the text itself, not a file. */
export const KNOWLEDGE_FILE_EXTENSIONS = [".md", ".markdown", ".txt"] as const;

/** The student handbook is indexed by the system under `procedure` with ids starting `stsv-`; uploads may not use them. */
export const isBuiltInSource = (source: Pick<KnowledgeSource, "sourceType" | "sourceId">) =>
  source.sourceType === "procedure" && source.sourceId.startsWith("stsv-");

/** UTF-8 size of a text, as the server measures it. */
export const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;
