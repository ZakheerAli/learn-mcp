import type { McpServer } from "@modelcontextprotocol/server";
import { widgets } from "../dist/widgets";

export const widgetUris = {
  orders: "ui://stockroom/orders",
  sales: "ui://stockroom/sales",
  "order-form": "ui://stockroom/order-form",
};

const mimeType = "text/html;profile=mcp-app";

export function registerWidgets(server: McpServer) {
  for (const name of Object.keys(widgetUris) as Array<keyof typeof widgetUris>) {
    const uri = widgetUris[name];
    server.registerResource(name, uri, { mimeType }, async () => ({
      contents: [{ uri, mimeType, text: widgets[name] }],
    }));
  }
}
