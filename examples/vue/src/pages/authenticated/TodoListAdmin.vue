<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import { fetchWithAuth } from "../../oidc";
import type { TodoItem } from "../../../server/data/todos";

const usersTodos = shallowRef<{ userId: string; todos: TodoItem[] }[]>();
const isDeleting = ref(false);

async function loadTodos() {
    const response = await fetchWithAuth("/api/express/todos/all");
    if (!response.ok) throw response;
    usersTodos.value = await response.json();
}

onMounted(loadTodos);

async function deleteTodo(userId: string, todoId: number) {
    if (isDeleting.value) return;

    isDeleting.value = true;
    const response = await fetchWithAuth(`/api/express/todos/${encodeURIComponent(userId)}/${todoId}`, {
        method: "DELETE"
    });
    if (!response.ok) throw response;
    await loadTodos();
    isDeleting.value = false;
}
</script>

<template>
    <h1>Todo List Admin</h1>
    <p>Todos from every user, grouped by user ID.</p>
    <p v-if="!usersTodos" role="status">Loading todos...</p>
    <template v-else>
        <p v-if="usersTodos.length === 0" class="empty-state">No user todos yet.</p>
        <section v-for="{ userId, todos } in usersTodos" :key="userId" class="todo-group">
            <h2>
                User: <code>{{ userId }}</code>
            </h2>
            <p v-if="todos.length === 0" class="empty-state">No todos.</p>
            <ul v-else class="todo-list">
                <li v-for="todo in todos" :key="todo.id">
                    <span>{{ todo.name }}</span>
                    <button
                        type="button"
                        class="button-danger"
                        :disabled="isDeleting"
                        :aria-label="`Delete ${todo.name} for ${userId}`"
                        @click="deleteTodo(userId, todo.id)"
                    >
                        Delete
                    </button>
                </li>
            </ul>
        </section>
    </template>
</template>
