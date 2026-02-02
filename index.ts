import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// Store active WebSocket connections
const connections = new Map<string, WebSocket>();

const server = new Server(
  {
    name: "websocat-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Connect to a WebSocket server
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "websocket_connect",
        description: "Connect to a WebSocket server",
        inputSchema: {
          type: "object",
          properties: {
            url: {
              type: "string",
              description: "WebSocket URL (e.g., ws://localhost:8080 or wss://example.com)",
            },
            connectionId: {
              type: "string",
              description: "Unique identifier for this connection (optional, auto-generated if not provided)",
            },
          },
          required: ["url"],
        },
      },
      {
        name: "websocket_send",
        description: "Send a message through a WebSocket connection",
        inputSchema: {
          type: "object",
          properties: {
            connectionId: {
              type: "string",
              description: "Connection ID to send the message through",
            },
            message: {
              type: "string",
              description: "Message to send",
            },
          },
          required: ["connectionId", "message"],
        },
      },
      {
        name: "websocket_receive",
        description: "Receive messages from a WebSocket connection (waits for messages)",
        inputSchema: {
          type: "object",
          properties: {
            connectionId: {
              type: "string",
              description: "Connection ID to receive messages from",
            },
            timeout: {
              type: "number",
              description: "Timeout in milliseconds (default: 5000)",
            },
            maxMessages: {
              type: "number",
              description: "Maximum number of messages to receive (default: 1)",
            },
          },
          required: ["connectionId"],
        },
      },
      {
        name: "websocket_close",
        description: "Close a WebSocket connection",
        inputSchema: {
          type: "object",
          properties: {
            connectionId: {
              type: "string",
              description: "Connection ID to close",
            },
            code: {
              type: "number",
              description: "Close code (default: 1000)",
            },
            reason: {
              type: "string",
              description: "Close reason (optional)",
            },
          },
          required: ["connectionId"],
        },
      },
      {
        name: "websocket_list",
        description: "List all active WebSocket connections",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "websocket_create_server",
        description: "Create a WebSocket server",
        inputSchema: {
          type: "object",
          properties: {
            port: {
              type: "number",
              description: "Port to listen on (default: 8080)",
            },
            hostname: {
              type: "string",
              description: "Hostname to bind to (default: localhost)",
            },
          },
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "websocket_connect": {
        const { url, connectionId } = args as {
          url: string;
          connectionId?: string;
        };

        const id = connectionId || `conn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        if (connections.has(id)) {
          return {
            content: [
              {
                type: "text",
                text: `Error: Connection with ID "${id}" already exists`,
              },
            ],
            isError: true,
          };
        }

        return new Promise((resolve) => {
          try {
            const ws = new WebSocket(url);

            ws.addEventListener("open", () => {
              connections.set(id, ws);
              resolve({
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      success: true,
                      connectionId: id,
                      url,
                      status: "connected",
                    }),
                  },
                ],
              });
            });

            ws.addEventListener("error", () => {
              resolve({
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      success: false,
                      error: "Failed to connect to WebSocket server",
                    }),
                  },
                ],
                isError: true,
              });
            });

            ws.addEventListener("close", () => {
              connections.delete(id);
            });
          } catch (error) {
            resolve({
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    success: false,
                    error: `Failed to create WebSocket: ${error instanceof Error ? error.message : String(error)}`,
                  }),
                },
              ],
              isError: true,
            });
          }
        });
      }

      case "websocket_send": {
        const { connectionId, message } = args as {
          connectionId: string;
          message: string;
        };

        const ws = connections.get(connectionId);
        if (!ws) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Connection "${connectionId}" not found`,
                }),
              },
            ],
            isError: true,
          };
        }

        if (ws.readyState !== WebSocket.OPEN) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Connection "${connectionId}" is not open (state: ${ws.readyState})`,
                }),
              },
            ],
            isError: true,
          };
        }

        try {
          ws.send(message);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: true,
                  connectionId,
                  message: "Message sent successfully",
                }),
              },
            ],
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Failed to send message: ${error instanceof Error ? error.message : String(error)}`,
                }),
              },
            ],
            isError: true,
          };
        }
      }

      case "websocket_receive": {
        const { connectionId, timeout = 5000, maxMessages = 1 } = args as {
          connectionId: string;
          timeout?: number;
          maxMessages?: number;
        };

        const ws = connections.get(connectionId);
        if (!ws) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Connection "${connectionId}" not found`,
                }),
              },
            ],
            isError: true,
          };
        }

        return new Promise((resolve) => {
          const messages: string[] = [];
          const startTime = Date.now();

          const messageHandler = (event: MessageEvent) => {
            messages.push(event.data as string);
            if (messages.length >= maxMessages) {
              cleanup();
              resolve({
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      success: true,
                      connectionId,
                      messages,
                      count: messages.length,
                    }),
                  },
                ],
              });
            }
          };

          const errorHandler = () => {
            cleanup();
            resolve({
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    success: false,
                    error: `Error receiving message`,
                  }),
                },
              ],
              isError: true,
            });
          };

          const timeoutId = setTimeout(() => {
            cleanup();
            resolve({
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    success: messages.length > 0,
                    connectionId,
                    messages,
                    count: messages.length,
                    timeout: true,
                  }),
                },
              ],
            });
          }, timeout);

          const cleanup = () => {
            ws.removeEventListener("message", messageHandler);
            ws.removeEventListener("error", errorHandler);
            clearTimeout(timeoutId);
          };

          ws.addEventListener("message", messageHandler);
          ws.addEventListener("error", errorHandler);
        });
      }

      case "websocket_close": {
        const { connectionId, code = 1000, reason } = args as {
          connectionId: string;
          code?: number;
          reason?: string;
        };

        const ws = connections.get(connectionId);
        if (!ws) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Connection "${connectionId}" not found`,
                }),
              },
            ],
            isError: true,
          };
        }

        try {
          ws.close(code, reason);
          connections.delete(connectionId);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: true,
                  connectionId,
                  message: "Connection closed",
                }),
              },
            ],
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Failed to close connection: ${error instanceof Error ? error.message : String(error)}`,
                }),
              },
            ],
            isError: true,
          };
        }
      }

      case "websocket_list": {
        const connectionList = Array.from(connections.entries()).map(
          ([id, ws]) => ({
            connectionId: id,
            readyState: ws.readyState,
            readyStateName:
              ws.readyState === WebSocket.CONNECTING
                ? "CONNECTING"
                : ws.readyState === WebSocket.OPEN
                  ? "OPEN"
                  : ws.readyState === WebSocket.CLOSING
                    ? "CLOSING"
                    : "CLOSED",
          })
        );

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                success: true,
                connections: connectionList,
                count: connectionList.length,
              }),
            },
          ],
        };
      }

      case "websocket_create_server": {
        const { port = 8080, hostname = "localhost" } = args as {
          port?: number;
          hostname?: string;
        };

        try {
          const server = Bun.serve({
            port,
            hostname,
            fetch(req, server) {
              const success = server.upgrade(req);
              if (success) {
                return undefined;
              }
              return new Response("Expected WebSocket", { status: 400 });
            },
            websocket: {
              open(ws) {
                const id = `server_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                connections.set(id, ws as unknown as WebSocket);
                ws.send(JSON.stringify({ type: "connected", connectionId: id }));
              },
              message(ws, message) {
                // Echo message back
                ws.send(message);
              },
              close(ws) {
                // Find and remove connection
                for (const [id, conn] of connections.entries()) {
                  if (conn === (ws as unknown as WebSocket)) {
                    connections.delete(id);
                    break;
                  }
                }
              },
            },
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: true,
                  message: `WebSocket server started`,
                  url: `ws://${hostname}:${port}`,
                  port,
                  hostname,
                }),
              },
            ],
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  success: false,
                  error: `Failed to create server: ${error instanceof Error ? error.message : String(error)}`,
                }),
              },
            ],
            isError: true,
          };
        }
      }

      default:
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                success: false,
                error: `Unknown tool: ${name}`,
              }),
            },
          ],
          isError: true,
        };
    }
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            success: false,
            error: `Tool execution error: ${error instanceof Error ? error.message : String(error)}`,
          }),
        },
      ],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("WebSocat MCP server running on stdio");
}

main().catch(console.error);
