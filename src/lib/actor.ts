import 'server-only'
// App del teléfono: cuando un empleado entra con su PIN en un teléfono con la sesión del dueño,
// sus movimientos se registran a su nombre y con sus permisos.
import { AsyncLocalStorage } from 'node:async_hooks'
export const actorStore = new AsyncLocalStorage<string>()
