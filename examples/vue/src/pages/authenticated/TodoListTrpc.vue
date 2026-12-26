<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { getOidc } from "../../oidc";
import type { TodoItem } from "../../../server/data/todos";

const todos = shallowRef<TodoItem[]>();
const newTodo = ref("");
const isSubmitting = ref(false);

async function loadTodos() {
    todos.value = await trpc.todos.list.query();
}

onMounted(loadTodos);

async function addTodo() {
    if (isSubmitting.value || newTodo.value.trim() === "") return;

    isSubmitting.value = true;
    await trpc.todos.add.mutate(newTodo.value);
    newTodo.value = "";
    await loadTodos();
    isSubmitting.value = false;
}
const trpc = createTRPCClient<import("../../../server/handlers/todos-trpc.js").Router>({
    links: [
        httpBatchLink({
            url: "/api/trpc" satisfies typeof import("../../../server/handlers/todos-trpc.js")["default"]["BASE_PATH"],
            headers: async () => {
                const oidc = await getOidc();

                return {
                    // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
                    Authorization: oidc.isUserLoggedIn
                        ? `Bearer ${await oidc.getAccessToken()}`
                        : undefined
                };
            }
        })
    ]
});
</script>

<template>
    <h1>Todo List (tRPC)</h1>
    <p>Your personal todo list, backed by tRPC.</p>
    <p v-if="!todos" role="status">Loading todos...</p>
    <template v-else>
        <p v-if="todos.length === 0" class="empty-state">No todos yet.</p>
        <ul v-else class="todo-list">
            <li v-for="todo in todos" :key="todo.id">{{ todo.name }}</li>
        </ul>
    </template>
    <form class="todo-form" @submit.prevent="addTodo">
        <label for="new-todo">New todo</label>
        <input
            id="new-todo"
            v-model="newTodo"
            name="todo"
            placeholder="What needs to be done?"
            :disabled="isSubmitting"
            required
        />
        <button type="submit" :disabled="isSubmitting || newTodo.trim() === ''">
            {{ isSubmitting ? "Adding..." : "Add todo" }}
        </button>
    </form>
</template>
