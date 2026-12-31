import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

// These describe the HTTP responses. No backend types are imported into the app.
export type TodoItem = { id: number; name: string };
export type UserTodos = { userId: string; todos: TodoItem[] };

@Injectable({ providedIn: 'root' })
export class TodoService {
  private readonly http = inject(HttpClient);

  getTodos() {
    return this.http.get<TodoItem[]>('/api/todos');
  }

  addTodo(name: string) {
    return this.http.post<TodoItem>('/api/todos', { name });
  }

  getAllTodos() {
    return this.http.get<UserTodos[]>('/api/todos/all');
  }

  deleteTodo(userId: string, todoId: number) {
    return this.http.delete<void>(`/api/todos/${encodeURIComponent(userId)}/${todoId}`);
  }
}
