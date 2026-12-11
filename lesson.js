import { chinese } from "./chinese.js";
import { english } from "./english.js";
import { createReportView } from "./reports.js";
import { reportEndpoint } from "./delivery.js";

const courses = { chinese, english };
const main = document.querySelector("main");
const storageKey = "language-review-v2";
const guestKey = "guest";
let profiles = {};
let profileKey = guestKey;
let currentRoute;
let session;

function emptyProfile(name = "") {
  return { name, attempts: {}, completed: {}, positions: {}, recent: {} };
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved?.profiles && Object.hasOwn(saved.profiles, saved.profileKey)) {
    profiles = saved.profiles;
    profileKey = saved.profileKey;
  } else {
    const old = JSON.parse(localStorage.getItem("language-review-v1"));
    if (old && typeof old === "object") {
      const { positions = {}, ...completed } = old;
      profiles[guestKey] = { ...emptyProfile(), completed, positions };
    }
  }
} catch {
  // The lesson works with in-memory progress if storage is blocked.
}

profiles[guestKey] ??= emptyProfile();
let profile = profiles[profileKey];

function saveProfiles() {
  try { localStorage.setItem(storageKey, JSON.stringify({ profiles, profileKey })); } catch {}
}

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children.flat().filter(child => child != null));
  return node;
}

function htmlLanguage(value, course) {
  return /\p{Script=Han}/u.test(value) ? { lang: "zh" } : course.id === "english" && !/[а-яё]/i.test(value) ? { lang: "en" } : {};
}

function routeUrl(course, topic = course.topics[0], mode = "review") {
  return `#${course.id}/${topic.id}/${mode}`;
}

function isDone(course, topic) {
  return profile.completed[`${course.id}/${topic.id}`] === true;
}

function lessonComplete(course) {
  return course.topics.every(topic => isDone(course, topic));
}

function countText(value, total) {
  return `${value} из ${total}`;
}

function example(course, [phrase, pronunciation, translation]) {
  return element("div", { class: "example" },
    element("strong", htmlLanguage(phrase, course), phrase),
    pronunciation ? element("span", { class: "secondary pinyin", lang: "zh-Latn" }, pronunciation) : null,
    element("span", { class: "secondary" }, translation));
}

function studyContent(course, topic) {
  const content = element("div", { class: "contents" });
  if (topic.notes?.length) {
    content.append(element("div", { class: "notes" }, topic.notes.map(note =>
      element("section", { class: "note" },
        element("h3", {}, note.title), element("p", {}, note.text),
        note.example ? example(course, note.example) : null))));
  }
  if (topic.words?.length) {
    content.append(element("dl", { class: "words" }, topic.words.map(([word, reading, meaning, explanation, phrase, pronunciation, translation]) =>
      element("div", { class: "word" },
        element("dt", {}, element("span", htmlLanguage(word, course), word),
          reading ? element("span", { class: "secondary pinyin", lang: "zh-Latn" }, reading) : null),
        element("dd", {}, element("strong", {}, meaning), element("p", {}, explanation),
          example(course, [phrase, pronunciation, translation]))))));
  }
  content.append(element("div", { class: "action-row" },
    element("a", { class: "btn primary", href: routeUrl(course, topic, "practice") }, "Перейти к упражнениям")));
  return content;
}

function normal(value) {
  return value.trim().toLowerCase().replace(/\s+/gu, " ").replace(/[.!?。！？]+$/u, "").trim();
}

function learnerForm() {
  const form = element("form", { class: "learner-form" });
  const input = element("input", { class: "entry", id: "learner-name", maxlength: "60", required: "", placeholder: "Твоё имя" });
  input.value = profile.name;
  const status = element("span", { class: "secondary", "aria-live": "polite" });
  form.append(
    element("label", { for: input.id }, "Имя ученика"),
    element("div", { class: "learner-controls" }, input, element("button", { class: "btn", type: "submit" }, "Сохранить")),
    status);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const name = input.value.trim().replace(/\s+/gu, " ");
    if (!name) {
      status.textContent = "Впиши имя.";
      input.focus();
      return;
    }
    const key = `name:${name.toLocaleLowerCase("ru")}`;
    if (!Object.hasOwn(profiles, key)) {
      if (profileKey === guestKey) {
        profiles[key] = { ...profile, name };
        profiles[guestKey] = emptyProfile();
      } else {
        profiles[key] = emptyProfile(name);
      }
    }
    profiles[key].name = name;
    profileKey = key;
    profile = profiles[key];
    saveProfiles();
    currentRoute = null;
    render();
    const savedInput = document.getElementById(input.id);
    savedInput.closest(".learner-panel").querySelector("summary").focus();
  });
  return element("details", { class: "learner-panel" }, element("summary", {}, profile.name || "Имя ученика"), form);
}

function practiceContent(course, topic) {
  const content = element("div", { class: "contents" });
  if (session.index === topic.exercises.length) {
    const finished = lessonComplete(course);
    const nextTopic = course.topics.slice(course.topics.indexOf(topic) + 1).find(item => !isDone(course, item))
      ?? course.topics.find(item => !isDone(course, item));
    content.append(element("div", { class: "completion" },
      element("h3", { tabindex: "-1" }, finished ? "Урок пройден" : "Тема пройдена"),
      finished ? null : element("p", {}, `Выполнено заданий: ${topic.exercises.length}.`),
      element("div", { class: "action-row" },
        finished
          ? element("button", { class: "btn", type: "button", "data-command": "restart-lesson" }, "Пройти заново")
          : element("button", { class: "btn", type: "button", "data-command": "restart" }, "Повторить тему"),
        element("a", { class: finished ? "btn primary" : "btn", href: `#${course.id}/results` }, finished ? "Отправить результат" : "Посмотреть результаты"),
        nextTopic ? element("a", { class: "btn primary", href: routeUrl(course, nextTopic) }, "Следующая тема") : null)));
    return content;
  }

  const exercise = topic.exercises[session.index];
  const step = countText(session.index + 1, topic.exercises.length);
  const form = element("form", { class: "question" });
  const feedback = element("div", { class: "feedback", "aria-live": "polite", hidden: "" });
  const next = element("button", { class: "btn primary", type: "button", "data-command": "next", hidden: "" },
    session.index + 1 === topic.exercises.length ? "Завершить тему" : "Следующее задание");
  const check = element("button", { class: "btn primary", type: "submit", disabled: "" }, "Проверить");
  let value = exercise.kind === "order" ? [] : "";
  let solutionShown = false;
  const heading = element("h3", { id: "question-heading", tabindex: "-1" }, exercise.prompt);
  form.append(heading);
  if (exercise.cue) form.append(element("p", { class: "secondary", ...htmlLanguage(exercise.cue, course) }, exercise.cue));

  function clearFeedback() {
    if (!feedback.hidden) {
      feedback.hidden = true;
      feedback.replaceChildren();
    }
    if (solutionShown) {
      solutionShown = false;
      next.hidden = true;
      next.textContent = session.index + 1 === topic.exercises.length ? "Завершить тему" : "Следующее задание";
    }
  }

  function makeChoice() {
    const options = element("div", { class: "options", role: "group", "aria-labelledby": heading.id });
    for (const option of exercise.options) {
      const button = element("button", { type: "button", "aria-pressed": "false", ...htmlLanguage(option, course) }, option);
      button.addEventListener("click", () => {
        clearFeedback();
        options.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        value = option;
        check.disabled = false;
      });
      options.append(button);
    }
    return options;
  }

  function makeOrder() {
    const assembly = element("div", { class: "options assembly", role: "group", "aria-label": "Ваше предложение" });
    const bank = element("div", { class: "options", role: "group", "aria-label": "Доступные слова" });
    const buttons = exercise.options.map((fragment, index) => {
      const button = element("button", { type: "button", ...htmlLanguage(fragment, course) }, fragment);
      button.addEventListener("click", () => {
        clearFeedback();
        value.push(index);
        updateOrder();
        (buttons.find(item => !item.disabled) || check).focus();
      });
      return button;
    });
    function updateOrder() {
      assembly.replaceChildren(...value.map(index => {
        const fragment = exercise.options[index];
        const button = element("button", { type: "button", ...htmlLanguage(fragment, course) }, fragment);
        button.addEventListener("click", () => {
          clearFeedback();
          value = value.filter(item => item !== index);
          updateOrder();
          buttons[index].focus();
        });
        return button;
      }));
      if (!value.length) assembly.append(element("span", { class: "secondary" }, "Нажимай на слова по порядку"));
      buttons.forEach((button, index) => { button.disabled = value.includes(index); });
      check.disabled = value.length !== exercise.options.length;
    }
    bank.append(...buttons);
    updateOrder();
    return element("div", { class: "question" }, assembly, bank);
  }

  function makeInput() {
    const input = element("input", { class: "entry", "aria-label": "Ответ", placeholder: "Ответ", maxlength: "160", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    input.addEventListener("input", () => {
      clearFeedback();
      value = input.value;
      check.disabled = !normal(value);
    });
    return input;
  }

  const control = exercise.kind === "order" ? makeOrder() : exercise.kind === "choice" ? makeChoice() : makeInput();
  form.append(control, feedback, element("div", { class: "action-row" }, check, next));
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (check.disabled) return;
    const answer = exercise.answer;
    const correct = exercise.kind === "order"
      ? answer.some(sequence => sequence.every((fragment, index) => fragment === exercise.options[value[index]]))
      : (Array.isArray(answer) ? answer : [answer]).some(option => normal(option) === normal(value));
    const key = `${course.id}/${topic.id}/${session.index}`;
    const attempt = profile.attempts[key] ??= { answers: [], revealed: false };
    const response = exercise.kind === "order" ? value.map(index => exercise.options[index]).join(" ") : value.trim();
    attempt.answers.push({ text: response, correct });
    saveProfiles();

    function reveal() {
      attempt.revealed = true;
      saveProfiles();
      solutionShown = true;
      feedback.replaceChildren(element("strong", {}, "Правильный ответ"),
        element("p", {}, exercise.kind === "order" ? answer[0].join(" ") : Array.isArray(answer) ? answer[0] : answer),
        element("p", {}, exercise.feedback));
      next.hidden = false;
      next.textContent = "Продолжить";
      next.focus();
    }

    feedback.hidden = false;
    feedback.className = `feedback ${correct ? "positive" : "retry"}`;
    if (correct) {
      feedback.replaceChildren(element("strong", {}, "Верно"), element("p", {}, exercise.feedback));
      if (exercise.kind === "choice") control.querySelector('[aria-pressed="true"]').classList.add("correct");
      control.querySelectorAll("button").forEach(button => { button.disabled = true; });
      if (exercise.kind === "input") control.readOnly = true;
      check.disabled = true;
      next.hidden = false;
      next.focus();
      return;
    }

    if (solutionShown) return;
    check.disabled = true;
    feedback.replaceChildren(element("strong", {}, "Попробуй ещё раз"),
      element("p", {}, exercise.kind === "order" ? "Нажми на слово в собранной фразе, чтобы вернуть его обратно." : "Измени ответ или посмотри подсказку."));
    const revealButton = element("button", { class: "btn", type: "button" }, "Показать ответ");
    revealButton.addEventListener("click", reveal);
    feedback.append(revealButton);
  });
  content.append(element("div", { class: "quiz-head" },
    element("span", {}, step),
    element("progress", { value: session.index + 1, max: topic.exercises.length, "aria-label": "Номер задания" })),
  form);
  return content;
}

function reportContent(course) {
  const restart = lessonComplete(course)
    ? element("button", { class: "btn", type: "button", "data-command": "restart-lesson" }, "Пройти заново")
    : null;
  return createReportView({ course, profile, endpoint: reportEndpoint, restart });
}

function sidebar(course, topic, mode) {
  const completed = course.topics.filter(item => isDone(course, item)).length;
  const navigation = element("nav", { class: "topics", "aria-label": "Темы урока" });
  const select = element("select", { id: "topic-picker" });
  for (const item of course.topics) {
    const link = element("a", { class: "topic-link", href: routeUrl(course, item, mode === "results" ? "review" : mode) },
      element("span", {}, item.title), isDone(course, item) ? element("span", { class: "done" }, "Пройдено") : null);
    if (item === topic && mode !== "results") link.setAttribute("aria-current", "page");
    navigation.append(link);
    select.append(element("option", { value: item.id }, item.title));
  }
  if (mode === "results") select.prepend(element("option", { value: "", disabled: "" }, "Выбрать тему"));
  select.value = mode === "results" ? "" : topic.id;
  select.addEventListener("change", () => { location.hash = routeUrl(course, course.topics.find(item => item.id === select.value), mode === "results" ? "review" : mode); });
  const results = element("a", { class: "btn results-link", href: `#${course.id}/results` }, "Результаты");
  if (mode === "results") results.setAttribute("aria-current", "page");
  const recent = course.topics.find(item => item.id === profile.recent?.[course.id]);
  const nextUnfinished = recent && !isDone(course, recent) ? recent : course.topics.find(item => !isDone(course, item));
  const resume = recent && nextUnfinished && mode !== "practice"
    ? element("a", { class: "btn primary resume-link", href: routeUrl(course, nextUnfinished, "practice") }, "Продолжить")
    : null;
  return element("aside", { class: "sidebar" },
    learnerForm(),
    element("div", { class: "progress-wrap" },
      element("div", { class: "progress-text" }, element("strong", {}, "Пройдено тем"), element("span", {}, countText(completed, course.topics.length))),
      element("progress", { value: completed, max: course.topics.length, "aria-label": "Пройдено тем" })),
    navigation, element("label", { class: "topic-picker", for: select.id }, "Тема", select), results, resume);
}

function render(focusQuestion = false) {
  const [language, topicId, requestedMode] = location.hash.slice(1).split("/");
  const course = Object.hasOwn(courses, language) ? courses[language]
    : Object.hasOwn(courses, profile.lastCourse) ? courses[profile.lastCourse] : chinese;
  const topic = course.topics.find(item => item.id === topicId) || course.topics[0];
  const mode = topicId === "results" ? "results" : requestedMode === "practice" ? requestedMode : "review";
  const route = mode === "results" ? `#${course.id}/results` : routeUrl(course, topic, mode);
  if (currentRoute !== route) {
    const savedIndex = profile.positions[`${course.id}/${topic.id}`];
    session = { index: Number.isInteger(savedIndex) && savedIndex >= 0 && savedIndex <= topic.exercises.length ? savedIndex : 0 };
  }
  currentRoute = route;
  main.classList.toggle("is-practice", mode === "practice");
  main.classList.toggle("is-report", mode === "results");
  if (mode === "practice" && (profile.recent?.[course.id] !== topic.id || profile.lastCourse !== course.id)) {
    profile.recent ??= {};
    profile.recent[course.id] = topic.id;
    profile.lastCourse = course.id;
    saveProfiles();
  }

  document.title = `${course.name}, ${mode === "results" ? "Результаты" : topic.title} | Уроки`;
  for (const link of document.querySelectorAll(".languages a")) {
    if (link.hash === `#${course.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  main.replaceChildren(
    element("div", { class: "hero" }, element("h1", {}, course.title), element("p", {}, course.description)),
    element("div", { class: "lesson-layout" },
      sidebar(course, topic, mode),
      element("article", { class: "lesson-card" },
        element("header", { class: "topic-header" }, element("h2", { tabindex: "-1" }, mode === "results" ? (lessonComplete(course) ? "Урок пройден" : "Результаты") : topic.title), mode === "results" ? null : element("p", {}, topic.intro),
          mode === "results" ? null : element("nav", { class: "mode", "aria-label": "Режим урока" }, [["review", "Повторение"], ["practice", "Упражнения"]].map(([key, label]) =>
            element("a", { href: routeUrl(course, topic, key), ...(key === mode ? { "aria-current": "page" } : {}) }, label)))),
        mode === "results" ? reportContent(course) : mode === "practice" ? practiceContent(course, topic) : studyContent(course, topic))));

  if (focusQuestion) (main.querySelector("h3[tabindex]") || main.querySelector("h2")).focus();
}

main.addEventListener("click", event => {
  const command = event.target.closest("[data-command]")?.dataset.command;
  if (!command) return;
  const [, language, topicId] = currentRoute.split(/[#/]/u);
  const course = courses[language];
  if (command === "restart-lesson") {
    if (!window.confirm("Пройти урок заново? Текущие ответы по этому языку будут удалены с этого устройства.")) return;
    const prefix = `${course.id}/`;
    for (const record of [profile.attempts, profile.completed, profile.positions]) {
      for (const key of Object.keys(record)) {
        if (key.startsWith(prefix)) delete record[key];
      }
    }
    if (profile.recent) delete profile.recent[course.id];
    saveProfiles();
    location.hash = routeUrl(course, course.topics[0], "practice");
    return;
  }
  const topic = course.topics.find(item => item.id === topicId);
  session.index = command === "restart" ? 0 : session.index + 1;
  const key = `${course.id}/${topic.id}`;
  profile.positions[key] = session.index;
  const topicFinished = session.index === topic.exercises.length;
  if (topicFinished) profile.completed[key] = true;
  saveProfiles();
  if (topicFinished && lessonComplete(course)) {
    location.hash = `#${course.id}/results`;
    return;
  }
  render(true);
});
window.addEventListener("hashchange", () => {
  if (location.hash === "#content") {
    main.querySelector("h2")?.focus();
    return;
  }
  window.scrollTo(0, 0);
  render();
});
render();

if (["http:", "https:"].includes(location.protocol) && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./offline.js").catch(() => {});
}
