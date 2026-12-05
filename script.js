
"use strict";

/* ==================================
   ANON 4.0 — FIREBASE CLOUD CORE
================================== */

const CONFIG = {
    maxPostLength: 1000,
    maxCommentLength: 500,
    maxComments: 300
};

const STORAGE = {
    saved: "anon_saved",
    notifications: "anon_notifications"
};

let posts = [];
let savedPosts = readStorage(STORAGE.saved, []);
let notifications = readStorage(STORAGE.notifications, []);

let currentUser = null;
let activeCategory = "Все";
let activeSort = "new";
let unsubscribePosts = null;

/* ==================================
   LOCAL STORAGE
================================== */

function readStorage(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
    } catch (error) {
        return fallback;
    }
}

function saveLocalData() {
    localStorage.setItem(STORAGE.saved, JSON.stringify(savedPosts));
    localStorage.setItem(
        STORAGE.notifications,
        JSON.stringify(notifications)
    );
}

function createId() {
    return Date.now().toString(36) +
        Math.random().toString(36).slice(2, 10);
}

/* ==================================
   FIREBASE AUTHENTICATION
================================== */

async function startFirebase() {
    try {
        if (!window.anonAuth || !window.anonDb) {
            throw new Error("Firebase SDK не подключён. Проверь index.html.");
        }

        const result = await window.anonAuth.signInAnonymously();
        currentUser = result.user;

        console.log("ANON user:", currentUser.uid);

        listenToPosts();
    } catch (error) {
        console.error("Firebase auth error:", error);
        alert("Не удалось подключиться к ANON. Проверь интернет и настройки Firebase.");
    }
}

/* ==================================
   FIRESTORE POSTS
================================== */

function listenToPosts() {
    if (unsubscribePosts) unsubscribePosts();

    unsubscribePosts = window.anonDb
        .collection("posts")
        .orderBy("createdAt", "desc")
        .onSnapshot(async snapshot => {
            try {
                const loaded = await Promise.all(
                    snapshot.docs.map(async doc => {
                        const data = doc.data();

                        const likesSnapshot = await doc.ref
                            .collection("likes")
                            .get();

                        const commentsSnapshot = await doc.ref
                            .collection("comments")
                            .get();

                        const timestamp = data.createdAt?.toMillis
                            ? data.createdAt.toMillis()
                            : Date.now();

                        return {
                            id: doc.id,
                            text: data.text || "",
                            category: data.category || "Мысли",
                            authorId: data.authorUid,
                            timestamp,
                            date: new Date(timestamp).toLocaleString("ru-RU"),
                            likes: likesSnapshot.docs.map(item => item.id),
                            comments: commentsSnapshot.docs.map(item => ({
                                id: item.id,
                                text: item.data().text || "",
                                authorId: item.data().authorUid,
                                date: item.data().createdAt?.toDate
                                    ? item.data().createdAt.toDate().toLocaleString("ru-RU")
                                    : ""
                            }))
                        };
                    })
                );

                posts = loaded;

                savedPosts = savedPosts.filter(id =>
                    posts.some(post => post.id === id)
                );

                saveLocalData();
                renderAll();
            } catch (error) {
                console.error("Posts loading error:", error);
            }
        }, error => {
            console.error("Firestore listener error:", error);
            alert("Не удалось загрузить публикации из облака.");
        });
}

/* ==================================
   DOM HELPERS
================================== */

function element(tag, className, text) {
    const node = document.createElement(tag);

    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;

    return node;
}

function button(text, className, callback) {
    const node = element("button", className, text);
    node.type = "button";
    node.addEventListener("click", callback);
    return node;
}

function getPost(postId) {
    return posts.find(post => post.id === postId);
}

/* ==================================
   NOTIFICATIONS
================================== */

function addNotification(message) {
    notifications.unshift({
        id: createId(),
        message,
        date: new Date().toLocaleString("ru-RU"),
        read: false
    });

    notifications = notifications.slice(0, 100);
    saveLocalData();
    renderNotifications();
}

function renderNotifications() {
    const container = document.getElementById("notifications");
    if (!container) return;

    container.replaceChildren();

    if (!notifications.length) {
        container.appendChild(
            element("div", "empty-state", "Уведомлений пока нет")
        );
        return;
    }

    notifications.forEach(item => {
        const card = element("div", "post");

        card.append(
            element("p", "", item.message),
            element("small", "post-date", item.date)
        );

        container.appendChild(card);
    });
}

/* ==================================
   CATEGORY SELECTORS
================================== */

function setupCategorySelectors() {
    document.querySelectorAll(".composer").forEach(composer => {
        if (composer.querySelector(".category-select")) return;

        const select = element("select", "category-select");

        select.setAttribute("aria-label", "Категория публикации");

        ["Мысли", "Истории", "Признания"].forEach(value => {
            const option = element("option", "", value);
            option.value = value;
            select.appendChild(option);
        });

        const textarea = composer.querySelector("textarea");

        if (textarea) {
            textarea.insertAdjacentElement("afterend", select);
        } else {
            composer.appendChild(select);
        }
    });
}

function getSelectedCategory(inputId) {
    const input = document.getElementById(inputId);
    const composer = input?.closest(".composer");

    return composer?.querySelector(".category-select")?.value || "Мысли";
}

/* ==================================
   CREATE POSTS
================================== */

function addPost() {
    publishPost("postText");
}

function addPostFromPage() {
    publishPost("newPostText");
}

async function publishPost(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;

    const text = input.value.trim();

    if (!currentUser) {
        alert("Подключаемся к ANON. Попробуй ещё раз через несколько секунд.");
        return;
    }

    if (!text) {
        alert("Напиши текст перед публикацией.");
        return;
    }

    if (text.length > CONFIG.maxPostLength) {
        alert("Максимум 1000 символов.");
        return;
    }

    const category = getSelectedCategory(inputId);

    try {
        await window.anonDb.collection("posts").add({
            text,
            category,
            authorUid: currentUser.uid,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        input.value = "";

        const select = input.closest(".composer")
            ?.querySelector(".category-select");

        if (select) select.value = "Мысли";

        activeCategory = "Все";

        document.querySelectorAll(".filter").forEach(item => {
            item.classList.toggle(
                "active",
                item.dataset.category === "Все"
            );
        });

        showScreen("home");
        addNotification("Твоя публикация создана.");
    } catch (error) {
        console.error("Post creation error:", error);
        alert("Не удалось опубликовать запись. Проверь подключение.");
    }
}

/* ==================================
   FILTERING AND SORTING
================================== */

function getVisiblePosts() {
    let result = [...posts];

    if (activeCategory !== "Все") {
        result = result.filter(post =>
            post.category === activeCategory
        );
    }

    if (activeSort === "popular") {
        result.sort((a, b) =>
            b.likes.length - a.likes.length ||
            b.timestamp - a.timestamp
        );
    } else {
        result.sort((a, b) => b.timestamp - a.timestamp);
    }

    return result;
}

/* ==================================
   POST CARD
================================== */

function createPostCard(post) {
    const card = element("article", "post");

    const top = element("div", "post-top");
    const author = element("div", "post-author");
    const avatar = element("div", "post-avatar", "A");
    const info = element("div");

    info.append(
        element("strong", "", "Аноним"),
        element("div", "post-date", post.date)
    );

    author.append(avatar, info);

    top.append(
        author,
        element("span", "post-category", post.category)
    );

    const content = element("p", "post-text", post.text);
    const actions = element("div", "post-actions");

    const liked = currentUser &&
        post.likes.includes(currentUser.uid);

    actions.appendChild(
        button(
            `${liked ? "♥" : "♡"} ${post.likes.length}`,
            liked ? "active" : "",
            () => toggleLike(post.id)
        )
    );

    actions.appendChild(
        button(
            `Комментарии (${post.comments.length})`,
            "",
            () => openComments(post.id)
        )
    );

    const isSaved = savedPosts.includes(post.id);

    actions.appendChild(
        button(
            isSaved ? "★ Сохранено" : "☆ Сохранить",
            isSaved ? "active" : "",
            () => toggleSaved(post.id)
        )
    );

    if (currentUser && post.authorId === currentUser.uid) {
        actions.appendChild(
            button("Изменить", "", () => editPost(post.id))
        );

        actions.appendChild(
            button("Удалить", "", () => deletePost(post.id))
        );
    }

    card.append(top, content, actions);

    return card;
}

/* ==================================
   RENDER POSTS
================================== */

function renderPosts(containerId, list) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.replaceChildren();

    if (!list.length) {
        container.appendChild(
            element("div", "empty-state", "Здесь пока ничего нет.")
        );
        return;
    }

    list.forEach(post => {
        container.appendChild(createPostCard(post));
    });
}

/* ==================================
   LIKES
================================== */


async function toggleLike(postId) {
    if (!currentUser) return;

    const postRef = window.anonDb
        .collection("posts")
        .doc(postId);

    const likeRef = postRef
        .collection("likes")
        .doc(currentUser.uid);

    try {
        const [existing, postDoc] = await Promise.all([
            likeRef.get(),
            postRef.get()
        ]);

        if (existing.exists) {
            await likeRef.delete();
            return;
        }

        await likeRef.set({
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        if (!postDoc.exists) return;

        const authorUid = postDoc.data().authorUid;

        // Не отправляем уведомление самому себе
        if (authorUid === currentUser.uid) return;

        try {
            await window.anonDb.collection("notifications").add({
                recipientUid: authorUid,
                actorUid: currentUser.uid,
                type: "like",
                postId: postId,
                read: false,
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        } catch (notificationError) {
            console.error("Notification error:", notificationError);
        }

    } catch (error) {
        console.error("Like error:", error);
        alert("Не удалось поставить лайк.");
    }
}

/* ==================================
   SAVED POSTS
================================== */

function toggleSaved(postId) {
    if (savedPosts.includes(postId)) {
        savedPosts = savedPosts.filter(id => id !== postId);
    } else {
        savedPosts.push(postId);
    }

    saveLocalData();
    renderAll();
}

/* ==================================
   EDIT POSTS
================================== */

async function editPost(postId) {
    const post = getPost(postId);

    if (!post || post.authorId !== currentUser?.uid) return;

    const updated = prompt("Измени публикацию:", post.text);
    if (updated === null) return;

    const text = updated.trim();

    if (!text || text.length > CONFIG.maxPostLength) {
        alert("Текст должен содержать от 1 до 1000 символов.");
        return;
    }

    try {
        await window.anonDb.collection("posts").doc(postId).update({
            text,
            category: post.category
        });
    } catch (error) {
        console.error("Edit error:", error);
        alert("Не удалось изменить публикацию.");
    }
}

/* ==================================
   DELETE POSTS
================================== */

async function deletePost(postId) {
    const post = getPost(postId);

    if (!post || post.authorId !== currentUser?.uid) return;

    if (!confirm("Точно удалить эту публикацию?")) return;

    try {
        const postRef = window.anonDb.collection("posts").doc(postId);

        const comments = await postRef.collection("comments").get();
        const likes = await postRef.collection("likes").get();

        const batch = window.anonDb.batch();

        comments.docs.forEach(doc => batch.delete(doc.ref));
        likes.docs.forEach(doc => batch.delete(doc.ref));
        batch.delete(postRef);

        await batch.commit();
    } catch (error) {
        console.error("Delete error:", error);
        alert("Не удалось удалить публикацию.");
    }
}

/* ==================================
   COMMENTS
================================== */

async function openComments(postId) {
    const post = getPost(postId);
    if (!post) return;

    const oldDialog = document.getElementById("anonCommentsDialog");
    if (oldDialog) oldDialog.remove();

    const dialog = element("dialog");
    dialog.id = "anonCommentsDialog";

    dialog.style.cssText = `
        width: min(92%, 500px);
        max-height: 85vh;
        margin: auto;
        padding: 20px;
        color: #f5f2fa;
        background: #12101b;
        border: 1px solid #392b50;
        border-radius: 20px;
    `;

    const heading = element("h3", "", "Комментарии");
    const list = element("div");

    list.style.cssText = `
        max-height: 45vh;
        overflow-y: auto;
        margin: 15px 0;
    `;

    const form = document.createElement("form");
    form.method = "dialog";

    const input = element("textarea");
    input.placeholder = "Напиши комментарий...";
    input.maxLength = CONFIG.maxCommentLength;
    input.required = true;

    const send = element("button", "primary-btn", "Отправить");
    send.type = "submit";

    const close = element("button", "", "Закрыть");
    close.type = "button";
    close.style.marginLeft = "10px";
    close.addEventListener("click", () => dialog.close());

    async function loadComments() {
        list.replaceChildren();

        try {
            const snapshot = await window.anonDb
                .collection("posts")
                .doc(postId)
                .collection("comments")
                .orderBy("createdAt", "asc")
                .get();

            if (snapshot.empty) {
                list.appendChild(
                    element("p", "empty-state", "Комментариев пока нет.")
                );
                return;
            }

            snapshot.docs.forEach(doc => {
                const data = doc.data();
                const date = data.createdAt?.toDate
                    ? data.createdAt.toDate().toLocaleString("ru-RU")
                    : "";

                const item = element("div", "post");
                item.style.marginBottom = "8px";

                item.append(
                    element("p", "post-text", data.text),
                    element("small", "post-date", date)
                );

                list.appendChild(item);
            });
        } catch (error) {
            console.error("Comments loading error:", error);
            list.appendChild(
                element("p", "empty-state", "Не удалось загрузить комментарии.")
            );
        }
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const text = input.value.trim();

        if (!text || !currentUser) return;

        if (text.length > CONFIG.maxCommentLength) {
            alert("Максимум 500 символов.");
            return;
        }

        if (post.comments.length >= CONFIG.maxComments) {
            alert("Достигнут лимит комментариев.");
            return;
        }

        try {
            await window.anonDb
                .collection("posts")
                .doc(postId)
                .collection("comments")
                .add({
                    text,
                    authorUid: currentUser.uid,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                });

            input.value = "";
            await loadComments();
        } catch (error) {
            console.error("Comment error:", error);
            alert("Не удалось отправить комментарий.");
        }
    });

    form.append(input, send, close);
    dialog.append(heading, list, form);
    document.body.appendChild(dialog);

    dialog.addEventListener("close", () => dialog.remove());

    await loadComments();

    if (typeof dialog.showModal === "function") {
        dialog.showModal();
    } else {
        alert("Открой приложение в современном браузере.");
        dialog.remove();
    }
}

/* ==================================
   SEARCH
================================== */

function setupSearch() {
    const input = document.getElementById("searchInput");
    if (!input) return;

    input.addEventListener("input", () => {
        const query = input.value.toLowerCase().trim();

        const result = posts.filter(post =>
            post.text.toLowerCase().includes(query) ||
            post.category.toLowerCase().includes(query)
        );

        renderPosts("searchFeed", result);
    });
}

/* ==================================
   FILTERS
================================== */

function setupFilters() {
    document.querySelectorAll(".filter").forEach(item => {
        item.addEventListener("click", () => {
            document.querySelectorAll(".filter").forEach(button => {
                button.classList.remove("active");
            });

            item.classList.add("active");
            activeCategory = item.dataset.category || "Все";

            renderPosts("feed", getVisiblePosts());
        });
    });
}

/* ==================================
   SORTING
================================== */

function setupSorting() {
    const select = document.getElementById("sortSelect");
    if (!select) return;

    select.addEventListener("change", () => {
        activeSort = select.value === "popular" ? "popular" : "new";
        renderPosts("feed", getVisiblePosts());
    });
}

/* ==================================
   NAVIGATION
================================== */

function showScreen(screenName, clickedButton) {
    const target = document.getElementById(screenName);
    if (!target) return;

    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.remove("active");
    });

    target.classList.add("active");

    document.querySelectorAll(".bottom-nav button").forEach(item => {
        item.classList.remove("active");
    });

    if (clickedButton) {
        clickedButton.classList.add("active");
    } else {
        const navButton = document.querySelector(
            `.bottom-nav button[onclick*="'${screenName}'"]`
        );

        if (navButton) navButton.classList.add("active");
    }

    if (screenName === "saved") {
        renderPosts(
            "savedFeed",
            posts.filter(post => savedPosts.includes(post.id))
        );
    }

    if (screenName === "notifications") renderNotifications();
    if (screenName === "profile") updatePostCount();
}

/* ==================================
   PROFILE
================================== */

function updatePostCount() {
    const count = document.getElementById("postCount");

    if (count) {
        count.textContent = currentUser
            ? posts.filter(post => post.authorId === currentUser.uid).length
            : 0;
    }
}

/* ==================================
   MAIN RENDER
================================== */

function renderAll() {
    renderPosts("feed", getVisiblePosts());

    renderPosts(
        "savedFeed",
        posts.filter(post => savedPosts.includes(post.id))
    );

    renderPosts("searchFeed", posts);
    renderNotifications();
    updatePostCount();
}

/* ==================================
   START APPLICATION
================================== */

function initANON() {
    setupCategorySelectors();
    setupFilters();
    setupSearch();
    setupSorting();

    renderAll();
    showScreen("home");

    startFirebase();
}

initANON();

// ANON — регистрация приложения
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js")
            .then(() => {
                console.log("ANON: приложение подключено");
            })
            .catch((error) => {
                console.error("ANON SW Error:", error);
            });
    });
}
