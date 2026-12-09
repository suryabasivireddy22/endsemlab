const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const DB_PATH = path.join(ROOT, "db.json");
const PUBLIC_PATH = path.join(ROOT, "public");
const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

async function readDatabase() {
  return JSON.parse(await fs.readFile(DB_PATH, "utf8"));
}

async function writeDatabase(database) {
  const temporaryPath = `${DB_PATH}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(database, null, 2)}\n`, "utf8");
  await fs.rename(temporaryPath, DB_PATH);
}

let databaseQueue = Promise.resolve();

function updateDatabase(update) {
  const operation = databaseQueue.then(async () => {
    const database = await readDatabase();
    const result = await update(database);
    if (result?.save) await writeDatabase(database);
    return result?.value;
  });
  databaseQueue = operation.catch(() => {});
  return operation;
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, { "Content-Type": CONTENT_TYPES[".json"] });
  response.end(JSON.stringify(data));
}

async function readRequestBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) {
      throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 });
  }
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/state") {
    await databaseQueue;
    return sendJson(response, 200, await readDatabase());
  }

  if (request.method === "POST" && url.pathname === "/api/loans") {
    const body = await readRequestBody(request);
    const result = await updateDatabase((database) => {
      const member = database.members.find((item) => item.id === body.memberId);
      const book = database.books.find((item) => item.id === body.bookId);
      if (!member || !book) {
        return { value: { statusCode: 400, body: { error: "Choose a valid member and book." } } };
      }
      if (book.availableCopies < 1) {
        return { value: { statusCode: 409, body: { error: "No copies of this book are currently available." } } };
      }
      const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(body.dueAt)
        ? new Date(`${body.dueAt}T00:00:00.000Z`)
        : null;
      if (!dueDate || Number.isNaN(dueDate.getTime()) || dueDate.toISOString().slice(0, 10) !== body.dueAt ||
          body.dueAt < new Date().toISOString().slice(0, 10)) {
        return { value: { statusCode: 400, body: { error: "The due date must be today or later." } } };
      }

      const loan = {
        id: randomUUID(),
        bookId: book.id,
        memberId: member.id,
        checkedOutAt: new Date().toISOString().slice(0, 10),
        dueAt: body.dueAt,
        returnedAt: null
      };
      book.availableCopies -= 1;
      database.loans.unshift(loan);
      return { save: true, value: { statusCode: 201, body: loan } };
    });
    return sendJson(response, result.statusCode, result.body);
  }

  const returnMatch = url.pathname.match(/^\/api\/loans\/([^/]+)\/return$/);
  if (request.method === "POST" && returnMatch) {
    const result = await updateDatabase((database) => {
      const loan = database.loans.find((item) => item.id === decodeURIComponent(returnMatch[1]));
      if (!loan) return { value: { statusCode: 404, body: { error: "Loan record not found." } } };
      if (loan.returnedAt) {
        return { value: { statusCode: 409, body: { error: "This book has already been returned." } } };
      }
      const book = database.books.find((item) => item.id === loan.bookId);
      if (!book) {
        return { value: { statusCode: 500, body: { error: "The book for this loan is missing from the database." } } };
      }
      loan.returnedAt = new Date().toISOString().slice(0, 10);
      book.availableCopies = Math.min(book.totalCopies, book.availableCopies + 1);
      return { save: true, value: { statusCode: 200, body: loan } };
    });
    return sendJson(response, result.statusCode, result.body);
  }

  return sendJson(response, 404, { error: "API route not found." });
}

async function serveStatic(response, pathname) {
  const relativePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const filePath = path.resolve(PUBLIC_PATH, relativePath);
  if (!filePath.startsWith(`${PUBLIC_PATH}${path.sep}`)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  try {
    const content = await fs.readFile(filePath);
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[path.extname(filePath)] || "application/octet-stream"
    });
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404);
      return response.end("Not found");
    }
    throw error;
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
    } else if (request.method === "GET") {
      await serveStatic(response, url.pathname);
    } else {
      sendJson(response, 405, { error: "Method not allowed." });
    }
  } catch (error) {
    console.error(error);
    if (!response.headersSent) {
      sendJson(response, error.statusCode || 500, { error: error.statusCode ? error.message : "The request could not be completed." });
    } else {
      response.destroy(error);
    }
  }
});

server.listen(PORT, () => {
  console.log(`Shelfwise is running at http://localhost:${PORT}`);
});
