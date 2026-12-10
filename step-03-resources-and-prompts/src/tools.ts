import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const noteId = z.uuid().describe("Note ID returned by create_note or list_notes");
const noteFields = z.strictObject({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(2000),
  tag: z.string().trim().toLowerCase().min(1).max(24).regex(/^[a-z0-9-]+$/).default("general"),
});
const summary = noteFields.omit({ body: true }).extend({ id: noteId });
const noteSchema = summary.extend({ body: noteFields.shape.body });
export type Note = z.infer<typeof noteSchema>;
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

function result(text: string, structuredContent: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text }], structuredContent };
}

function failure(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

export function registerNoteTools(server: McpServer, notes: KVNamespace, onChange: () => void) {
  server.registerTool("list_notes", {
    description: "List saved notes by title and ID. Use an optional exact tag to narrow the list and a cursor to continue it.",
    inputSchema: z.strictObject({
      tag: noteFields.shape.tag.unwrap().optional(),
      cursor: z.string().min(1).max(4096).optional(),
      limit: z.number().int().min(1).max(20).default(10),
    }),
    outputSchema: z.object({ notes: z.array(summary), cursor: z.string().nullable() }),
    annotations: readOnly,
  }, async ({ tag, cursor, limit }) => {
    let page: KVNamespaceListResult<{ title: string; tag: string }>;
    try {
      page = await notes.list({ prefix: "note:", cursor, limit });
    } catch (error) {
      if (cursor) return failure("Could not continue the list. Run list_notes without a cursor to start again.");
      throw error;
    }
    const items = page.keys.flatMap(({ name, metadata }) =>
      metadata && (!tag || metadata.tag === tag) ? [{ ...metadata, id: name.slice(name.lastIndexOf(":") + 1) }] : [],
    );
    return result(`Found ${items.length} notes on this page.`, {
      notes: items,
      cursor: page.list_complete ? null : page.cursor,
    });
  });

  server.registerTool("get_note", {
    description: "Read one saved note, including its full body, using its tag and exact note ID from list_notes.",
    inputSchema: z.strictObject({ id: noteId, tag: noteFields.shape.tag }),
    outputSchema: noteSchema,
    annotations: readOnly,
  }, async ({ id, tag }) => {
    const note = await notes.get<z.infer<typeof noteSchema>>(`note:${id}`, "json");
    if (!note || note.tag !== tag) return failure("Note not found. Use list_notes to find its current ID and tag.");
    return result("Found the requested note.", note);
  });

  server.registerTool("create_note", {
    description: "Save a new note with a title and body. Add a short tag to group it with related notes.",
    inputSchema: noteFields,
    outputSchema: summary,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ title, body, tag }) => {
    const id = crypto.randomUUID();
    await notes.put(`note:${id}`, JSON.stringify({ id, title, body, tag }), {
      metadata: { title, tag },
    });
    onChange();
    return result("Saved the new note. Keep its ID and tag to read or remove it.", { id, title, tag });
  });

  server.registerTool("delete_note", {
    description: "Permanently delete one saved note by its exact ID and tag. Pass confirm only after the user explicitly confirms this deletion.",
    inputSchema: z.strictObject({ id: noteId, tag: noteFields.shape.tag, confirm: z.boolean().default(false) }),
    outputSchema: z.object({ id: noteId, deleted: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ id, tag, confirm }) => {
    if (!confirm) return failure("Ask the user to confirm deleting this note before retrying with confirm set to true.");
    const key = `note:${id}`;
    const note = await notes.get<Note>(key, "json");
    if (!note || note.tag !== tag) {
      return failure("Note not found. Use list_notes to check the note ID and tag.");
    }
    await notes.delete(key);
    onChange();
    return result("Deleted the note.", { id, deleted: true });
  });
}
