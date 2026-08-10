/*
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * auditLog.js — 本地审计日志服务
 * 记录关键安全事件：解锁、修改主密码、导出备份等。仅存储本地，不上传。
 */

import { dbg } from '../utils/debug.js'

const STORAGE_KEY = 'pm_audit_log'
const MAX_LOGS = 100

const TYPE_MAP = {
  VAULT_UNLOCK: { title: '保险库解锁', icon: 'fingerprint' },
  VAULT_UNLOCK_FAILED: { title: '解锁失败', icon: 'lock-on' },
  EXPORT_BACKUP: { title: '加密导出(备份)', icon: 'download' },
  IMPORT_BACKUP: { title: '加密备份恢复', icon: 'upload' },
  CHANGE_MASTER_PASSWORD: { title: '修改主密码', icon: 'key' },
  RESET_MASTER_PASSWORD_BY_SQ: { title: '安全问题重置主密码', icon: 'user' },
  VAULT_WIPED_BY_FAILED_ATTEMPTS: { title: '失败次数过多擦除保险库', icon: 'delete' },
  EXPORT_PLAIN: { title: '明文导出(密码/备忘录)', icon: 'download' },
  IMPORT_PLAIN: { title: '明文导入(密码/备忘录)', icon: 'upload' },
}

let _deviceName
function getDeviceName() {
  if (_deviceName) return _deviceName
  try {
    const sys = uni.getSystemInfoSync()
    _deviceName = sys.model || sys.deviceBrand || sys.brand || '本机'
  } catch (e) {
    _deviceName = '本机'
  }
  return _deviceName
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export const AuditTypes = Object.keys(TYPE_MAP).reduce((acc, key) => {
  acc[key] = key
  return acc
}, {})

export function getAuditLogs() {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY)
    return Array.isArray(raw) ? raw : []
  } catch (e) {
    return []
  }
}

export function addAuditLog(type, status = 'success') {
  const meta = TYPE_MAP[type] || { title: '未知操作', icon: 'tips' }
  dbg('auditLog', 'addAuditLog type=', type, 'status=', status)
  const logs = getAuditLogs()
  const entry = {
    id: generateId(),
    type,
    title: meta.title,
    icon: meta.icon,
    status: status === 'success' || status === 'failure' ? status : 'success',
    time: new Date().toISOString(),
    device: getDeviceName(),
  }
  logs.unshift(entry)
  if (logs.length > MAX_LOGS) logs.length = MAX_LOGS
  try {
    uni.setStorageSync(STORAGE_KEY, logs)
  } catch (e) {
    console.error('[auditLog] 写入日志失败:', e.message)
  }
}

export function clearAuditLogs() {
  dbg('auditLog', 'clearAuditLogs')
  try {
    uni.removeStorageSync(STORAGE_KEY)
  } catch (e) {
    console.error('[auditLog] 清除日志失败:', e.message)
  }
}
