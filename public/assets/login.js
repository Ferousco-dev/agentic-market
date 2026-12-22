const form = document.getElementById("door");
const field = document.getElementById("password");
const problem = document.getElementById("problem");
const button = form.querySelector("button");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  problem.textContent = "";
  if (field.value.length === 0) {
    problem.textContent = "Type your password first.";
    field.focus();
    return;
  }
  button.disabled = true;
  try {
    const reply = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: field.value }),
    });
    if (reply.ok) {
      location.replace("/");
      return;
    }
    const body = await reply.json().catch(() => null);
    problem.textContent = body?.message ?? "We could not sign you in. Please try again.";
  } catch {
    problem.textContent = "We could not reach the village. Check your connection and try again.";
  }
  button.disabled = false;
  field.select();
});
