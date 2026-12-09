const state = { books: [], members: [], loans: [], view: "overview" };
const $ = (selector) => document.querySelector(selector);
const loanRows = $("#loan-rows");
const searchInput = $("#search-input");
const statusFilter = $("#status-filter");
const memberFilter = $("#member-filter");
const dialog = $("#checkout-dialog");
const checkoutForm = $("#checkout-form");
const today = dateKey(new Date());
let toastTimer;

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateLabel(value) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function loanStatus(loan) {
  if (loan.returnedAt) return "returned";
  return loan.dueAt < today ? "overdue" : "borrowed";
}

function getBook(id) { return state.books.find((book) => book.id === id); }
function getMember(id) { return state.members.find((member) => member.id === id); }

function bookCover(book) {
  const colors = {
    Fiction: "#829879", "Personal growth": "#c79366", Memoir: "#8a7b9d",
    "Science fiction": "#668a9e", Design: "#c27d70", Science: "#7388a8"
  };
  const color = colors[book.category] || "#718c7d";
  return `<span class="book-cover" style="background:${color}" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M4 3.5h8v9H4zm2 2h4m-4 2h4"/></svg></span>`;
}

function renderStats() {
  const activeLoans = state.loans.filter((loan) => !loan.returnedAt);
  const overdueLoans = activeLoans.filter((loan) => loanStatus(loan) === "overdue");
  const weekEnd = new Date();
  weekEnd.setDate(weekEnd.getDate() + 7);
  const dueThisWeek = activeLoans.filter((loan) => loan.dueAt >= today && loan.dueAt <= dateKey(weekEnd));
  $("#stat-books").textContent = state.books.reduce((total, book) => total + book.totalCopies, 0);
  $("#stat-titles").textContent = state.books.length;
  $("#stat-borrowed").textContent = activeLoans.length;
  $("#stat-members").textContent = new Set(activeLoans.map((loan) => loan.memberId)).size;
  $("#stat-due").textContent = dueThisWeek.length;
  $("#stat-overdue").textContent = overdueLoans.length;
  $("#stat-available").textContent = state.books.reduce((total, book) => total + book.availableCopies, 0);
}

function getFilteredLoans() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  return state.loans.filter((loan) => {
    const book = getBook(loan.bookId);
    const member = getMember(loan.memberId);
    if (!book || !member) return false;
    const searchMatches = !query || `${book.title} ${book.author} ${member.name} ${member.email}`.toLocaleLowerCase().includes(query);
    const statusMatches = statusFilter.value === "all" || loanStatus(loan) === statusFilter.value;
    const memberMatches = memberFilter.value === "all" || loan.memberId === memberFilter.value;
    return searchMatches && statusMatches && memberMatches;
  });
}

function renderLoanTable() {
  const loans = getFilteredLoans();
  $("#table-title").textContent = state.view === "loans" ? "All loan history" : "Recent activity";
  $("#table-description").textContent = state.view === "loans"
    ? "Every checkout and return, organized by library member."
    : "Keep track of every book checked out and returned.";
  $("#results-count").textContent = `${loans.length} ${loans.length === 1 ? "record" : "records"}`;
  if (!loans.length) {
    loanRows.innerHTML = '<tr><td class="empty-cell" colspan="6">No matching loan records. Try changing your filters.</td></tr>';
    return;
  }
  const visibleLoans = state.view === "overview" ? loans.slice(0, 7) : loans;
  loanRows.innerHTML = visibleLoans.map((loan) => {
    const book = getBook(loan.bookId);
    const member = getMember(loan.memberId);
    const status = loanStatus(loan);
    const memberIndex = state.members.findIndex((item) => item.id === member.id);
    const action = status === "returned"
      ? '<span class="returned-label">Completed</span>'
      : `<button class="return-button" data-return-id="${encodeURIComponent(loan.id)}">Return book</button>`;
    return `<tr>
      <td><div class="book-cell">${bookCover(book)}<div><div class="book-title">${escapeHtml(book.title)}</div><div class="book-author">${escapeHtml(book.author)}</div></div></div></td>
      <td><div class="member-cell"><span class="member-avatar avatar-${memberIndex % 4}">${escapeHtml(member.initials)}</span><div><div class="member-name">${escapeHtml(member.name)}</div><div class="member-email">${escapeHtml(member.email)}</div></div></div></td>
      <td>${dateLabel(loan.checkedOutAt)}</td><td>${dateLabel(loan.dueAt)}</td>
      <td><span class="status-badge status-${status}">${status === "borrowed" ? "Borrowed" : status === "overdue" ? "Overdue" : "Returned"}</span></td>
      <td>${action}</td>
    </tr>`;
  }).join("");
  loanRows.querySelectorAll("[data-return-id]").forEach((button) => {
    button.addEventListener("click", () => returnBook(button.dataset.returnId));
  });
}

function renderBooksTable() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const books = state.books.filter((book) => `${book.title} ${book.author} ${book.category} ${book.isbn}`.toLocaleLowerCase().includes(query));
  $("#table-title").textContent = "Book collection";
  $("#table-description").textContent = "Browse titles, availability, and collection details.";
  $("#results-count").textContent = `${books.length} ${books.length === 1 ? "title" : "titles"}`;
  loanRows.innerHTML = books.length ? books.map((book) => `<tr>
    <td><div class="book-cell">${bookCover(book)}<div><div class="book-title">${escapeHtml(book.title)}</div><div class="book-author">${escapeHtml(book.author)}</div></div></div></td>
    <td>${escapeHtml(book.category)}</td><td>${escapeHtml(book.isbn)}</td><td>${book.totalCopies}</td>
    <td class="${book.availableCopies ? "collection-available" : "collection-unavailable"}">${book.availableCopies} available</td>
    <td><button class="return-button collection-checkout" data-book-id="${escapeHtml(book.id)}" ${book.availableCopies ? "" : "disabled"}>Check out</button></td>
  </tr>`).join("") : '<tr><td class="empty-cell" colspan="6">No books match your search.</td></tr>';
  loanRows.querySelectorAll(".collection-checkout").forEach((button) => {
    button.addEventListener("click", () => openCheckout(button.dataset.bookId));
  });
}

function render() {
  renderStats();
  const isBooks = state.view === "books";
  $(".table-wrap table").classList.toggle("collection-table", isBooks);
  $(".table-wrap thead").innerHTML = isBooks
    ? "<tr><th>BOOK</th><th>CATEGORY</th><th>ISBN</th><th>IN COLLECTION</th><th>AVAILABILITY</th><th></th></tr>"
    : "<tr><th>BOOK</th><th>MEMBER</th><th>CHECKED OUT</th><th>DUE DATE</th><th>STATUS</th><th></th></tr>";
  $(".table-controls").hidden = isBooks;
  if (isBooks) renderBooksTable(); else renderLoanTable();
}

function populateFilters() {
  memberFilter.innerHTML = '<option value="all">All members</option>' + state.members.map((member) =>
    `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`
  ).join("");
  $("#checkout-member").innerHTML = '<option value="">Select a member</option>' + state.members.map((member) =>
    `<option value="${escapeHtml(member.id)}">${escapeHtml(member.name)}</option>`
  ).join("");
  populateBookOptions();
}

function populateBookOptions(selectedId) {
  const availableBooks = state.books.filter((book) => book.availableCopies > 0);
  $("#checkout-book").innerHTML = '<option value="">Select an available book</option>' + availableBooks.map((book) =>
    `<option value="${escapeHtml(book.id)}" ${book.id === selectedId ? "selected" : ""}>${escapeHtml(book.title)} — ${book.availableCopies} available</option>`
  ).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

async function loadState() {
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("Could not load library data.");
  Object.assign(state, await response.json());
  populateFilters();
  render();
}

async function returnBook(id) {
  const response = await fetch(`/api/loans/${encodeURIComponent(id)}/return`, { method: "POST" });
  const result = await response.json();
  if (!response.ok) return showToast(result.error || "Could not return this book.");
  await loadState();
  showToast("Book returned. Your loan history has been updated.");
}

function openCheckout(bookId) {
  populateBookOptions(bookId);
  $("#form-error").textContent = "";
  const due = new Date();
  due.setDate(due.getDate() + 14);
  $("#checkout-due").value = dateKey(due);
  $("#checkout-due").min = today;
  dialog.showModal();
}

function selectView(view) {
  state.view = view;
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  const labels = { overview: "Overview", loans: "Loan history", books: "Book collection" };
  $("#breadcrumb-current").textContent = labels[view];
  $("#page-title").innerHTML = view === "overview"
    ? `Good morning, Sarah <span class="wave">✳</span>`
    : view === "loans" ? "Loan history" : "Book collection";
  $("#page-subtitle").textContent = view === "overview"
    ? "Here’s what’s happening with your library today."
    : view === "loans" ? "A complete record of every book withdrawal and due date."
      : "Your shelves, their availability, and every title in the collection.";
  render();
}

document.querySelectorAll(".nav-item").forEach((item) => item.addEventListener("click", () => selectView(item.dataset.view)));
searchInput.addEventListener("input", render);
statusFilter.addEventListener("change", render);
memberFilter.addEventListener("change", render);
$("#open-checkout").addEventListener("click", () => openCheckout());
$("#close-checkout").addEventListener("click", () => dialog.close());
$("#cancel-checkout").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
checkoutForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#form-error").textContent = "";
  const formData = new FormData(checkoutForm);
  const response = await fetch("/api/loans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.fromEntries(formData))
  });
  const result = await response.json();
  if (!response.ok) {
    $("#form-error").textContent = result.error || "Could not check out this book.";
    return;
  }
  checkoutForm.reset();
  dialog.close();
  await loadState();
  showToast("Checkout saved to the member’s loan history.");
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
});

const now = new Date();
$("#today-label").textContent = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
const hour = now.getHours();
$("#page-title").innerHTML = `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, Sarah <span class="wave">✳</span>`;
loadState().catch((error) => {
  console.error(error);
  loanRows.innerHTML = '<tr><td class="empty-cell" colspan="6">Could not load the library database. Restart the server and refresh.</td></tr>';
  showToast("Could not connect to the library database.");
});
