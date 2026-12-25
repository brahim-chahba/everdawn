import { createServer } from "node:http";
import { createApp } from "./app.js";
import { createStore } from "./store.js";

const handle = createApp(createStore());

createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  let body;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  const answer = handle({ method: request.method, url: request.url, headers: request.headers, body });
  response.writeHead(answer.status, answer.headers).end(answer.body);
}).listen(3000, () => console.log("Harbor: http://localhost:3000"));
