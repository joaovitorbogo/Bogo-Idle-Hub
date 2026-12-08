import { contextBridge } from 'electron'

// API do painel; os métodos entram nas próximas tarefas.
contextBridge.exposeInMainWorld('hub', {})
