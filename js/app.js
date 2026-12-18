
import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  isConfigured
} from "./config.js";

import {
  parseQuestionCSV,
  extractPDFText
} from "./importer.js";

import {
  printCertificate
} from "./printables.js";

const $ = id => document.getElementById(id);

const state = {
  supabase: null,
  user: null,
  profile: null,
  activeTab: "overview",
  exams: [],
  takingExam: false
};

const client = () => state.supabase;

const escapeHTML = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

const message = (text, success = false) => {
  const element = $("authMessage");

  if (!element) return;

  element.textContent = text;
  element.className = "message" + (success ? " success" : "");
};

const contentError = text => {
  $("dashboardContent").innerHTML = `
    <div class="notice">${escapeHTML(text)}</div>
  `;
};

const isAdmin = () =>
  ["admin", "director"].includes(state.profile?.role);

const isTeacher = () =>
  state.profile?.role === "teacher";

const isStudent = () =>
  state.profile?.role === "student";

// ==========================================
// AUTHENTICATION TABS
// ==========================================

function setupTabs() {
  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(b => {
        b.classList.toggle("active", b === btn);
      });

      $("loginForm").classList.toggle(
        "hidden",
        btn.dataset.tab !== "login"
      );

      $("registerForm").classList.toggle(
        "hidden",
        btn.dataset.tab !== "register"
      );

      message("");
    });
  });

  $("regGrade").addEventListener("change", () => {
    $("streamLabel").classList.toggle(
      "hidden",
      !["11", "12"].includes($("regGrade").value)
    );
  });
}

// ==========================================
// STUDENT REGISTRATION
// ==========================================

async function registerStudent(e) {
  e.preventDefault();

  message("Creating account...");

  const grade = Number($("regGrade").value);

  const stream = [11, 12].includes(grade)
    ? $("regStream").value
    : "General";

  if ([11, 12].includes(grade) && !stream) {
    message("Choose Natural or Social stream.");
    return;
  }

  try {
    const { data, error } = await client().auth.signUp({
      email: $("regEmail").value.trim(),
      password: $("regPassword").value,

      options: {
        data: {
          full_name: $("regName").value.trim(),
          phone: $("regPhone").value.trim(),
          requested_role: "student",
          grade_level: grade,
          stream
        }
      }
    });

    if (error) throw error;

    message(
      data.session
        ? "Account created. You can sign in."
        : "Registration received. Check your email to confirm your account.",
      true
    );

    e.target.reset();

  } catch (err) {
    message(err.message);
  }
}

// ==========================================
// LOGIN
// ==========================================

async function login(e) {
  e.preventDefault();

  message("Signing in...");

  try {
    const { data, error } =
      await client().auth.signInWithPassword({
        email: $("loginEmail").value.trim(),
        password: $("loginPassword").value
      });

    if (error) throw error;

    state.user = data.user;

    await loadProfile();

  } catch (err) {
    message(err.message);
  }
}

// ==========================================
// LOAD USER PROFILE
// ==========================================

async function loadProfile() {
  const { data, error } = await client()
    .from("profiles")
    .select("*")
    .eq("id", state.user.id)
    .single();

  if (error) {
    message(
      "Your account profile is not ready. Contact the administrator. " +
      error.message
    );
    return;
  }

  state.profile = data;

  if (data.status && data.status !== "active") {
    message("Your account is not active. Contact the school administrator.");
    await client().auth.signOut();
    state.user = null;
    state.profile = null;
    return;
  }

  state.activeTab = "overview";

  showDashboard();
}

// ==========================================
// DASHBOARD
// ==========================================

function showDashboard() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");

  $("welcomeTitle").textContent =
    `Hello, ${state.profile.full_name || "User"}`;

  $("welcomeMeta").textContent =
    `${state.profile.email} · ${
      state.profile.student_code ||
      state.profile.teacher_code ||
      "School account"
    }`;

  $("roleBadge").textContent =
    state.profile.role.toUpperCase();

  const nav = [
    ["overview", "Overview"]
  ];

  if (isAdmin()) {
    nav.push(
      ["people", "People"],
      ["classes", "Classes & courses"],
      ["exams", "Examinations"],
      ["import", "Question import"],
      ["results", "Results"]
    );
  }

  if (isTeacher()) {
    nav.push(
      ["exams", "My examinations"],
      ["import", "Question import"],
      ["results", "Results"]
    );
  }

  if (isStudent()) {
    nav.push(
      ["exams", "Available exams"],
      ["results", "My results"],
      ["certificates", "Certificates"]
    );
  }

  $("dashboardNav").innerHTML = nav.map(([id, label]) => `
    <button
      class="nav-btn ${state.activeTab === id ? "active" : ""}"
      data-view="${id}">
      ${escapeHTML(label)}
    </button>
  `).join("");

  document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => {
      if (state.takingExam) return;

      state.activeTab = button.dataset.view;
      showDashboard();
    });
  });

  renderView().catch(err => {
    console.error(err);
    contentError(err.message || "Something went wrong.");
  });
}

// ==========================================
// DASHBOARD VIEW ROUTER
// ==========================================

async function renderView() {
  const role = state.profile.role;

  if (state.activeTab === "overview") {
    renderOverview();

  } else if (state.activeTab === "exams") {
    await renderExams();

  } else if (state.activeTab === "import") {
    await renderImport();

  } else if (state.activeTab === "results") {
    await renderResults();

  } else if (state.activeTab === "certificates") {
    await renderCertificates();

  } else if (state.activeTab === "people") {
    if (isAdmin()) await renderPeople();

  } else if (state.activeTab === "classes") {
    if (isAdmin()) await renderClasses();

  } else {
    contentError("Page not found.");
  }
}

// ==========================================
// OVERVIEW
// ==========================================

function renderOverview() {
  $("dashboardContent").innerHTML = `
    <div class="grid">

      <div class="card">
        <h3>Account role</h3>
        <div class="stat">${escapeHTML(state.profile.role)}</div>
        <p class="muted small">
          Your permissions depend on your school role.
        </p>
      </div>

      <div class="card">
        <h3>Account status</h3>
        <div class="stat">
          ${escapeHTML(state.profile.status || "Unknown")}
        </div>
      </div>

      <div class="card">
        <h3>Student ID</h3>
        <div class="stat">
          ${escapeHTML(state.profile.student_code || "—")}
        </div>
      </div>

      <div class="card">
        <h3>Grade</h3>
        <div class="stat">
          ${escapeHTML(state.profile.grade_level || "—")}
        </div>
      </div>

    </div>

    <div class="notice">
      Student registration does not grant staff privileges.
      Administrators control staff roles and access.
    </div>
  `;
}

// ==========================================
// LOAD EXAMINATIONS
// ==========================================

async function loadExams() {
  let query = client()
    .from("exams")
    .select(`
      id,
      title,
      instructions,
      grade_level,
      stream,
      opens_at,
      closes_at,
      pass_mark,
      status,
      course_id
    `)
    .order("opens_at");

  if (isStudent()) {
    query = query.eq("status", "published");
  }

  const { data, error } = await query;

  if (error) throw error;

  state.exams = data || [];

  return state.exams;
}

// ==========================================
// EXAMINATIONS PAGE
// ==========================================

async function renderExams() {
  const exams = await loadExams();

  if (isStudent()) {
    await renderStudentExams(exams);
    return;
  }

  await renderStaffExams(exams);
}

// ==========================================
// STUDENT EXAMINATIONS
// ==========================================

async function renderStudentExams(exams) {
  const { data: attempts, error } = await client()
    .from("exam_attempts")
    .select("exam_id,status")
    .eq("student_id", state.user.id);

  if (error) throw error;

  const attempted = new Set(
    (attempts || []).map(a => a.exam_id)
  );

  const now = Date.now();

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>Available examinations</h3>

      <p class="muted small">
        An examination is available only between its opening
        and closing times.
      </p>

      <div class="stack">

        ${exams.map(exam => {
          const opens = Date.parse(exam.opens_at);
          const closes = Date.parse(exam.closes_at);

          const open =
            Number.isFinite(opens) &&
            Number.isFinite(closes) &&
            now >= opens &&
            now <= closes;

          const done = attempted.has(exam.id);

          const eligible =
            Number(exam.grade_level) ===
              Number(state.profile.grade_level) &&
            (
              !exam.stream ||
              exam.stream === "General" ||
              exam.stream === state.profile.stream
            );

          return `
            <div class="question">

              <b>${escapeHTML(exam.title)}</b>

              <p class="muted small">
                Grade ${exam.grade_level}
                · ${escapeHTML(exam.stream || "General")}
                · Pass mark: ${exam.pass_mark}%
              </p>

              <p class="muted small">
                Opens: ${
                  Number.isFinite(opens)
                    ? new Date(opens).toLocaleString()
                    : "Not specified"
                }
                <br>
                Closes: ${
                  Number.isFinite(closes)
                    ? new Date(closes).toLocaleString()
                    : "Not specified"
                }
              </p>

              ${
                !eligible
                  ? '<span class="badge">Not assigned to your grade/stream</span>'
                  : done
                  ? '<span class="badge">Already started or submitted</span>'
                  : open
                  ? `
                    <button
                      class="btn btn-primary"
                      data-start="${escapeHTML(exam.id)}">
                      Start examination
                    </button>
                  `
                  : '<span class="badge">Not currently available</span>'
              }

            </div>
          `;
        }).join("") || "No published examinations."}

      </div>
    </div>
  `;

  document.querySelectorAll("[data-start]").forEach(button => {
    button.addEventListener("click", () => {
      startExam(button.dataset.start);
    });
  });
}

// ==========================================
// STAFF EXAMINATIONS
// ==========================================

async function renderStaffExams(exams) {
  const counts = {};

  if (exams.length) {
    const ids = exams.map(x => x.id);

    const { data, error } = await client()
      .from("questions")
      .select("exam_id")
      .in("exam_id", ids);

    if (error) throw error;

    (data || []).forEach(q => {
      counts[q.exam_id] = (counts[q.exam_id] || 0) + 1;
    });
  }

  $("dashboardContent").innerHTML = `
    ${isAdmin() ? `
      <div class="card">

        <h3>Create examination</h3>

        <form id="examForm" class="form">

          <label>
            Exam title
            <input name="title" required>
          </label>

          <label>
            Grade
            <select name="grade_level" required>
              <option value="9">Grade 9</option>
              <option value="10">Grade 10</option>
              <option value="11">Grade 11</option>
              <option value="12">Grade 12</option>
            </select>
          </label>

          <label>
            Stream
            <select name="stream">
              <option value="General">General</option>
              <option value="Natural">Natural</option>
              <option value="Social">Social</option>
            </select>
          </label>

          <div class="inline">

            <label>
              Opens at
              <input name="opens_at" type="datetime-local" required>
            </label>

            <label>
              Closes at
              <input name="closes_at" type="datetime-local" required>
            </label>

          </div>

          <label>
            Passing mark (%)
            <input
              name="pass_mark"
              type="number"
              min="1"
              max="100"
              value="50"
              required>
          </label>

          <label>
            Instructions
            <textarea name="instructions" rows="3"></textarea>
          </label>

          <button class="btn btn-primary">
            Create draft examination
          </button>

        </form>
      </div>
    ` : ""}

    <div class="card">

      <h3>${isTeacher() ? "My examinations" : "Manage examinations"}</h3>

      <div class="stack">

        ${exams.map(exam => {
          const count = counts[exam.id] || 0;

          return `
            <div class="question">

              <b>${escapeHTML(exam.title)}</b>

              <p class="muted small">
                Grade ${exam.grade_level}
                · ${escapeHTML(exam.stream || "General")}
                · ${count} question(s)
                · Status: ${escapeHTML(exam.status)}
              </p>

              ${
                exam.status === "draft"
                  ? `
                    <button
                      class="btn btn-secondary"
                      data-upload="${escapeHTML(exam.id)}">
                      Upload questions
                    </button>
                  `
                  : ""
              }

              ${
                isAdmin() && exam.status === "draft"
                  ? `
                    <button
                      class="btn btn-primary"
                      data-publish="${escapeHTML(exam.id)}"
                      ${count === 0 ? "disabled" : ""}>
                      Publish examination
                    </button>
                  `
                  : ""
              }

              ${
                exam.status === "published"
                  ? '<span class="badge">Published</span>'
                  : ""
              }

            </div>
          `;
        }).join("") || "No examinations found."}

      </div>
    </div>
  `;

  if (isAdmin()) {
    $("examForm").addEventListener("submit", createExam);
  }

  document.querySelectorAll("[data-publish]").forEach(button => {
    button.addEventListener("click", () => {
      publishExam(button.dataset.publish);
    });
  });

  document.querySelectorAll("[data-upload]").forEach(button => {
    button.addEventListener("click", () => {
      state.selectedExamId = button.dataset.upload;
      state.activeTab = "import";
      showDashboard();
    });
  });
}

// ==========================================
// CREATE DRAFT EXAMINATION
// ==========================================

async function createExam(e) {
  e.preventDefault();

  if (!isAdmin()) {
    alert("Only administrators can create examinations.");
    return;
  }

  const form = new FormData(e.target);

  const opens = new Date(form.get("opens_at"));
  const closes = new Date(form.get("closes_at"));

  if (closes <= opens) {
    alert("Closing time must be after opening time.");
    return;
  }

  const grade = Number(form.get("grade_level"));
  const stream = form.get("stream");

  if ([9, 10].includes(grade) && stream !== "General") {
    alert("Grades 9 and 10 must use General stream.");
    return;
  }

  const payload = {
    title: String(form.get("title")).trim(),
    grade_level: grade,
    stream,
    opens_at: opens.toISOString(),
    closes_at: closes.toISOString(),
    pass_mark: Number(form.get("pass_mark")),
    instructions: form.get("instructions"),
    created_by: state.user.id,
    status: "draft"
  };

  try {
    const { data, error } = await client()
      .from("exams")
      .insert(payload)
      .select("id")
      .single();

    if (error) throw error;

    alert("Draft examination created successfully.");

    state.selectedExamId = data.id;
    state.activeTab = "import";

    showDashboard();

  } catch (err) {
    alert("Could not create examination: " + err.message);
  }
}

// ==========================================
// PUBLISH EXAMINATION
// ==========================================

async function publishExam(examId) {
  if (!isAdmin()) {
    alert("Only administrators or directors can publish examinations.");
    return;
  }

  try {
    const { count, error: countError } = await client()
      .from("questions")
      .select("id", {
        count: "exact",
        head: true
      })
      .eq("exam_id", examId);

    if (countError) throw countError;

    if (!count || count < 1) {
      alert("Upload questions before publishing this examination.");
      return;
    }

    const confirmed = confirm(
      `This examination contains ${count} questions. Publish it now?`
    );

    if (!confirmed) return;

    const { data, error } = await client()
      .from("exams")
      .update({ status: "published" })
      .eq("id", examId)
      .eq("status", "draft")
      .select("id");

    if (error) throw error;

    if (!data || data.length === 0) {
      throw new Error(
        "No examination was updated. Check your permissions and exam status."
      );
    }

    alert("Examination published successfully.");

    await renderExams();

  } catch (err) {
    alert("Publishing failed: " + err.message);
  }
}

// ==========================================
// QUESTION IMPORT
// ==========================================

async function renderImport() {
  if (!["admin", "director", "teacher"].includes(state.profile.role)) {
    contentError("You do not have permission to import questions.");
    return;
  }

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>Import examination questions</h3>

      <p class="muted small">
        Required CSV columns:
        question_text, option_a, option_b, option_c,
        option_d, correct_option, points, explanation.
      </p>

      <form id="importForm" class="form">

        <label>
          Target examination

          <select name="exam_id" id="importExam" required>
            <option value="">Loading draft examinations...</option>
          </select>
        </label>

        <label>
          CSV question file
          <input
            type="file"
            name="file"
            accept=".csv,text/csv"
            required>
        </label>

        <button class="btn btn-primary">
          Validate and import CSV
        </button>

      </form>

      <div id="importStatus" class="message"></div>

      <div class="notice">
        PDF text extraction is available below. Review extracted
        text and convert it into the required CSV format before importing.
      </div>

      <label class="small">
        Extract text from PDF

        <input
          id="pdfFile"
          type="file"
          accept="application/pdf">
      </label>

      <pre id="pdfText" class="small"></pre>

    </div>
  `;

  const select = $("importExam");
  const status = $("importStatus");

  let query = client()
    .from("exams")
    .select("id,title,status,course_id")
    .eq("status", "draft")
    .order("title");

  // NOTE:
  // Teacher exam restrictions must also be enforced by
  // Supabase RLS using the actual teacher-course relationship.

  const { data: exams, error } = await query;

  if (error) {
    select.innerHTML = `
      <option value="">Could not load examinations</option>
    `;

    status.textContent = error.message;
    return;
  }

  const drafts = exams || [];

  if (!drafts.length) {
    select.innerHTML = `
      <option value="">No draft examinations available</option>
    `;
  } else {
    select.innerHTML = `
      <option value="">Choose draft examination</option>
    `;

    drafts.forEach(exam => {
      const option = document.createElement("option");

      option.value = exam.id;
      option.textContent = exam.title;

      select.appendChild(option);
    });

    if (state.selectedExamId &&
        drafts.some(x => x.id === state.selectedExamId)) {
      select.value = state.selectedExamId;
    }
  }

  $("importForm").addEventListener("submit", async e => {
    e.preventDefault();

    status.textContent = "Validating CSV file...";
    status.className = "message";

    const submitButton = e.target.querySelector("button");
    submitButton.disabled = true;

    try {
      const examId = select.value;

      if (!examId) {
        throw new Error("Please choose a draft examination.");
      }

      const exam = drafts.find(x => x.id === examId);

      if (!exam) {
        throw new Error("Selected examination was not found.");
      }

      const file = e.target.elements.file.files[0];

      if (!file) {
        throw new Error("Please select a CSV file.");
      }

      const rows = await parseQuestionCSV(file);

      if (!rows.length) {
        throw new Error("No question rows found.");
      }

      if (rows.length > 1000) {
        throw new Error(
          "Import is limited to 1,000 questions per batch."
        );
      }

      const payload = rows.map(row => ({
        ...row,
        exam_id: examId,
        created_by: state.user.id
      }));

      const { error: insertError } = await client()
        .from("questions")
        .insert(payload);

      if (insertError) throw insertError;

      status.textContent =
        `Successfully imported ${rows.length} questions.`;

      status.className = "message success";

      e.target.reset();

      select.value = examId;

      state.selectedExamId = examId;

    } catch (err) {
      console.error("Question import error:", err);

      status.textContent = err.message;
      status.className = "message";

    } finally {
      submitButton.disabled = false;
    }
  });

  $("pdfFile").addEventListener("change", async e => {
    const file = e.target.files[0];

    if (!file) return;

    $("pdfText").textContent = "Extracting PDF text...";

    try {
      const extractedText = await extractPDFText(file);

      $("pdfText").textContent = extractedText;

    } catch (err) {
      $("pdfText").textContent = err.message;
    }
  });
}

// ==========================================
// START EXAMINATION
// ==========================================

async function startExam(examId) {
  if (!isStudent()) {
    alert("Only students can start examinations.");
    return;
  }

  if (state.takingExam) return;

  const exam = state.exams.find(x => x.id === examId);

  if (!exam) {
    alert("Examination not found.");
    return;
  }

  const now = Date.now();

  if (
    now < Date.parse(exam.opens_at) ||
    now > Date.parse(exam.closes_at)
  ) {
    alert("This examination is not currently available.");
    return;
  }

  try {
    const { data: attempt, error } =
      await client().rpc("start_exam_attempt", {
        p_exam_id: examId
      });

    if (error) throw error;

    const attemptId =
      typeof attempt === "string"
        ? attempt
        : attempt?.attempt_id || attempt?.id;

    if (!attemptId) {
      throw new Error("Could not create an examination attempt.");
    }

    const { data: questions, error: questionError } =
      await client().rpc("get_exam_questions", {
        p_attempt_id: attemptId
      });

    if (questionError) throw questionError;

    if (!questions || questions.length === 0) {
      throw new Error("No questions were found for this examination.");
    }

    state.takingExam = true;

    renderTakingExam(exam, attemptId, questions);

  } catch (err) {
    alert("Could not start examination: " + err.message);
  }
}

// ==========================================
// STUDENT TAKING EXAMINATION
// ==========================================

function renderTakingExam(exam, attemptId, questions) {
  $("dashboardNav").classList.add("hidden");

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h2>${escapeHTML(exam.title)}</h2>

      <p class="notice">
        Answer all questions. Submit when you have finished.
        Your answers cannot be changed after submission.
      </p>

      <p class="muted small">
        Total questions: ${questions.length}
      </p>

      <form id="takeForm">

        ${questions.map((q, index) => `
          <div class="question">

            <p>
              <b>
                ${index + 1}.
                ${escapeHTML(q.question_text)}
              </b>

              <span class="badge">
                ${escapeHTML(q.points)} point(s)
              </span>
            </p>

            ${["A", "B", "C", "D"].map(key => `
              <label>
                <input
                  type="radio"
                  name="${escapeHTML(q.id)}"
                  value="${key}"
                  required>

                ${key}.
                ${escapeHTML(q["option_" + key.toLowerCase()])}
              </label>
            `).join("")}

          </div>
        `).join("")}

        <button class="btn btn-primary" type="submit">
          Submit examination
        </button>

      </form>
    </div>
  `;

  $("takeForm").addEventListener("submit", async e => {
    e.preventDefault();

    const unanswered = questions.filter(q => {
      return !new FormData(e.target).get(q.id);
    });

    if (unanswered.length) {
      alert(
        `Please answer all questions. ${unanswered.length} question(s) remain unanswered.`
      );
      return;
    }

    if (!confirm(
      "Submit your answers now? You cannot change them after submission."
    )) return;

    const submitButton = e.target.querySelector("button");
    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    const answers = questions.map(q => ({
      question_id: q.id,
      selected_option: new FormData(e.target).get(q.id)
    }));

    try {
      const { data, error } = await client().rpc(
        "submit_exam_attempt",
        {
          p_attempt_id: attemptId,
          p_answers: answers
        }
      );

      if (error) throw error;

      state.takingExam = false;

      $("dashboardNav").classList.remove("hidden");

      alert(`
Examination submitted successfully.

Your score: ${data.score}%
Result: ${data.passed ? "PASS" : "FAIL"}

${data.passed
  ? "Your certificate may now be available."
  : "You did not reach the passing mark."}
      `);

      state.activeTab = "results";

      showDashboard();

    } catch (err) {
      alert("Submission failed: " + err.message);

      submitButton.disabled = false;
      submitButton.textContent = "Submit examination";
    }
  });
}

// ==========================================
// EXAMINATION RESULTS
// ==========================================

async function renderResults() {
  const student = isStudent();

  let query = client()
    .from("exam_attempts")
    .select(`
      id,
      score,
      passed,
      submitted_at,
      exam_id,
      exams(title,pass_mark)
    `)
    .order("submitted_at", {
      ascending: false
    });

  if (student) {
    query = query.eq("student_id", state.user.id);
  }

  const { data, error } = await query;

  if (error) throw error;

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>
        ${student ? "My examination results" : "Examination results"}
      </h3>

      <div class="table-wrap">

        <table class="data-table">

          <thead>
            <tr>
              <th>Examination</th>
              <th>Score</th>
              <th>Pass mark</th>
              <th>Result</th>
              <th>Submitted</th>
            </tr>
          </thead>

          <tbody>

            ${(data || []).map(result => `
              <tr>

                <td>
                  ${escapeHTML(result.exams?.title || "Unknown exam")}
                </td>

                <td>${escapeHTML(result.score)}%</td>

                <td>${escapeHTML(result.exams?.pass_mark)}%</td>

                <td>
                  <span class="badge ${
                    result.passed ? "pass" : "fail"
                  }">
                    ${result.passed ? "PASS" : "FAIL"}
                  </span>
                </td>

                <td>
                  ${
                    result.submitted_at
                      ? new Date(result.submitted_at).toLocaleString()
                      : "In progress"
                  }
                </td>

              </tr>
            `).join("") || `
              <tr>
                <td colspan="5">No examination results found.</td>
              </tr>
            `}

          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ==========================================
// CERTIFICATES
// ==========================================

async function renderCertificates() {
  const { data, error } = await client()
    .from("certificates")
    .select(`
      id,
      certificate_no,
      issued_at,
      score,
      exam_title,
      exam_date,
      student_name
    `)
    .eq("student_id", state.user.id)
    .order("issued_at", {
      ascending: false
    });

  if (error) throw error;

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>My certificates</h3>

      <div class="stack">

        ${(data || []).map(certificate => `
          <div class="question inline">

            <div>
              <b>${escapeHTML(certificate.exam_title)}</b>

              <p class="muted small">
                ${escapeHTML(certificate.score)}%
                · ${new Date(certificate.issued_at).toLocaleDateString()}
                · ${escapeHTML(certificate.certificate_no)}
              </p>
            </div>

            <button
              class="btn btn-primary"
              data-cert="${escapeHTML(certificate.id)}">
              Print certificate
            </button>

          </div>
        `).join("") || `
          No certificates issued yet.
        `}

      </div>
    </div>
  `;

  document.querySelectorAll("[data-cert]").forEach(button => {
    button.addEventListener("click", () => {
      const certificate = data.find(
        c => c.id === button.dataset.cert
      );

      try {
        printCertificate(certificate);
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

// ==========================================
// PEOPLE MANAGEMENT
// ==========================================

async function renderPeople() {
  if (!isAdmin()) return;

  const { data, error } = await client()
    .from("profiles")
    .select(`
      id,
      full_name,
      email,
      role,
      status,
      student_code,
      teacher_code,
      grade_level,
      stream
    `)
    .order("created_at", {
      ascending: false
    })
    .limit(100);

  if (error) throw error;

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>School accounts (latest 100)</h3>

      <div class="table-wrap">

        <table class="data-table">

          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Student ID</th>
              <th>Teacher ID</th>
              <th>Grade</th>
              <th>Status</th>
            </tr>
          </thead>

          <tbody>

            ${(data || []).map(person => `
              <tr>
                <td>${escapeHTML(person.full_name)}</td>
                <td>${escapeHTML(person.email)}</td>
                <td>${escapeHTML(person.role)}</td>
                <td>${escapeHTML(person.student_code || "—")}</td>
                <td>${escapeHTML(person.teacher_code || "—")}</td>
                <td>
                  ${escapeHTML(person.grade_level || "—")}
                  ${escapeHTML(person.stream || "")}
                </td>
                <td>${escapeHTML(person.status)}</td>
              </tr>
            `).join("")}

          </tbody>
        </table>
      </div>
    </div>

    <div class="notice">
      Staff role changes must use a protected administrator workflow.
    </div>
  `;
}

// ==========================================
// CLASSES
// ==========================================

async function renderClasses() {
  if (!isAdmin()) return;

  const { data, error } = await client()
    .from("classes")
    .select(`
      id,
      name,
      grade_level,
      stream,
      academic_year
    `)
    .order("grade_level");

  if (error) throw error;

  $("dashboardContent").innerHTML = `
    <div class="card">

      <h3>Classes</h3>

      <div class="table-wrap">

        <table class="data-table">

          <thead>
            <tr>
              <th>Class</th>
              <th>Grade</th>
              <th>Stream</th>
              <th>Academic year</th>
            </tr>
          </thead>

          <tbody>

            ${(data || []).map(c => `
              <tr>
                <td>${escapeHTML(c.name)}</td>
                <td>${escapeHTML(c.grade_level)}</td>
                <td>${escapeHTML(c.stream)}</td>
                <td>${escapeHTML(c.academic_year)}</td>
              </tr>
            `).join("") || `
              <tr>
                <td colspan="4">No classes created yet.</td>
              </tr>
            `}

          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ==========================================
// LOGOUT
// ==========================================

async function logout() {
  if (state.takingExam) {
    const confirmed = confirm(
      "You are taking an examination. Are you sure you want to sign out?"
    );

    if (!confirmed) return;
  }

  await client().auth.signOut();

  state.user = null;
  state.profile = null;
  state.exams = [];
  state.activeTab = "overview";
  state.takingExam = false;
  state.selectedExamId = null;

  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
  $("logoutBtn").classList.add("hidden");
  $("dashboardNav").classList.remove("hidden");

  message("You have signed out.", true);
}

// ==========================================
// INITIALIZE APPLICATION
// ==========================================

async function init() {
  $("year").textContent = new Date().getFullYear();

  setupTabs();

  if (!isConfigured()) {
    $("connectionStatus").textContent =
      "Supabase not configured";

    message(
      "Open js/config.js and enter your Supabase URL and anon/publishable key."
    );

    return;
  }

  if (!window.supabase) {
    $("connectionStatus").textContent =
      "Supabase library unavailable";

    message(
      "Could not load Supabase JS. Check your internet connection."
    );

    return;
  }

  state.supabase = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );

  $("connectionStatus").textContent =
    "Connected to Supabase";

  $("loginForm").addEventListener("submit", login);

  $("registerForm").addEventListener(
    "submit",
    registerStudent
  );

  $("logoutBtn").addEventListener(
    "click",
    logout
  );

  const {
    data: { session },
    error
  } = await client().auth.getSession();

  if (error) {
    console.error(error);
  }

  if (session) {
    state.user = session.user;
    await loadProfile();
  }

  client().auth.onAuthStateChange(
    (_event, session) => {
      if (!session && state.profile) {
        logout();
      }
    }
  );

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js")
        .catch(console.error);
    });
  }
}

init();
