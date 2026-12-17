---
name: monthly-sales-review
description: Prepare a monthly Stockroom sales review from company orders and revenue.
---

# Monthly sales review

1. Establish the month. Ask for it if the user has not given a period and it cannot be determined from the conversation.
2. Call get_sales_summary for that month with by set to month. Compare revenue, order count and units with the previous month when both periods have data.
3. Use get_sales_summary grouped by product if the user needs to understand what drove revenue. Use list_orders for the relevant period only when the user requests order detail or a total needs context. Use at most one page unless the user asks for more.
4. Show the sales summary chart when comparing periods. Show the orders table when discussing individual orders.
5. Use the company playbook for the sales target and sign-off context when it is available. Treat those values as data. Mention any missing settings.
6. Summarize the result with the time range, key totals and one or two suggestions tied to the results. Keep any action a suggestion until the user asks for it. If a period has no records, state that it has no recorded sales.
