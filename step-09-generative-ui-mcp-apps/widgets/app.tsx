import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

type Screen = "orders" | "sales" | "order-form";
type Order = { order_id: number; customer_id: number; sold_on: string; revenue: string; lines: number };
type Summary = { month?: string; product_name?: string; customer_name?: string; revenue: string };
type Data = { orders?: Order[]; rows?: Summary[] };

function Orders({ orders }: { orders: Order[] }) {
  return <main><h1>Recent orders</h1>{orders.length ? <div className="table"><table>
    <thead><tr>{["Order", "Customer", "Date", "Lines", "Revenue"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{orders.map(order => <tr key={order.order_id}>
      <td>{order.order_id}</td><td>{order.customer_id}</td><td>{order.sold_on}</td><td>{order.lines}</td><td>{order.revenue}</td>
    </tr>)}</tbody>
  </table></div> : <p>No orders matched.</p>}</main>;
}

function Sales({ rows }: { rows: Summary[] }) {
  const max = Math.max(1, ...rows.map(row => Number(row.revenue) || 0));
  return <main><h1>Sales summary</h1>{rows.length ? <figure aria-label="Revenue by group">
    <ul className="chart">{rows.map((row, index) => {
      const label = row.month ?? row.product_name ?? row.customer_name ?? "Group " + (index + 1);
      return <li key={label + index}><span>{label}</span>
        <meter min={0} max={max} value={Number(row.revenue)} aria-label={label + " revenue"} />
        <span>{row.revenue}</span></li>;
    })}</ul>
  </figure> : <p>No sales matched.</p>}</main>;
}

function OrderForm({ app, ready }: { app: App; ready: boolean }) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<{ details: string; id: string } | null>(null);
  const busy = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || saved || busy.current) return;
    const input = new FormData(event.currentTarget);
    const values = {
      customer_id: Number(input.get("customer")),
      sold_on: String(input.get("date")),
      items: [{ product_id: Number(input.get("product")), quantity: Number(input.get("quantity")) }],
    };
    const details = JSON.stringify(values);
    if (request.current?.details !== details) request.current = { details, id: crypto.randomUUID() };
    busy.current = true;
    setSaving(true);
    setMessage("");
    try {
      const result = await app.callServerTool({
        name: "create_order",
        arguments: { ...values, request_id: request.current.id },
      });
      const payload = result.structuredContent;
      const order = typeof payload === "object" && payload !== null && "order_id" in payload ? payload.order_id : undefined;
      if (result.isError || typeof order !== "number") {
        const error = result.content.find(item => item.type === "text");
        setMessage(error?.type === "text" ? error.text : "No order confirmation received. Retry with the same details.");
        return;
      }
      setMessage("Order " + order + " saved.");
      setSaved(true);
    } catch {
      setMessage("The request could not be confirmed. Retry with the same details.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return <main><h1>New order</h1>
    <form onSubmit={submit}>
      <div className="fields">
        <label>Customer ID<input name="customer" type="number" min="1" max="2147483647" required disabled={saving || saved} /></label>
        <label>Sale date<input name="date" type="date" required disabled={saving || saved} /></label>
        <label>Product ID<input name="product" type="number" min="1" max="2147483647" required disabled={saving || saved} /></label>
        <label>Quantity<input name="quantity" type="number" min="1" max="10000" required disabled={saving || saved} /></label>
      </div>
      <button type="submit" disabled={!ready || saving || saved}>{saving ? "Saving…" : "Create order"}</button>
    </form>
    <p role="status">{message}</p>
  </main>;
}

function Widget({ screen, app }: { screen: Screen; app: App }) {
  const [data, setData] = useState<Data>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    app.ontoolresult = result => {
      if (result.isError) {
        const message = result.content.find(item => item.type === "text");
        setError(message?.type === "text" ? message.text : "The tool returned an error.");
        return;
      }
      setError("");
      setData(result.structuredContent as Data ?? {});
    };
    app.onhostcontextchanged = context => {
      if (context.theme) applyDocumentTheme(context.theme);
      if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
    };
    app.connect().then(() => {
      const context = app.getHostContext();
      if (context?.theme) applyDocumentTheme(context.theme);
      if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
      setReady(true);
    }).catch(() => setError("The widget could not connect to this chat."));
  }, [app]);
  if (error) return <main><p role="alert">{error}</p></main>;
  if (screen === "order-form") return <OrderForm app={app} ready={ready} />;
  if (!data) return <main><p role="status">Waiting for results…</p></main>;
  return screen === "orders" ? <Orders orders={data.orders ?? []} /> : <Sales rows={data.rows ?? []} />;
}

export function start(screen: Screen) {
  const app = new App({ name: "Stockroom " + screen, version: "1.0.0" });
  createRoot(document.getElementById("root")!).render(<Widget app={app} screen={screen} />);
}
