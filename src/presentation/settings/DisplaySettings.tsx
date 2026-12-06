import { Globe2, Mail, Send } from 'lucide-react';
import type { NotificationSettings } from '../../entities/index';

import { SectionHeader } from '../../components/Ui';
import { Toggle, eventLabels } from './views';
import type { SettingsProps } from './contracts';
import type { useIntegrationSettings } from './useIntegrationSettings';


export function NotificationSettingsPanel({ state, integrationStatus, toggleChannel, toggleEvent }: Pick<SettingsProps, 'state'> & { integrationStatus: ReturnType<typeof useIntegrationSettings>['integrationStatus']; toggleChannel: (key: keyof NotificationSettings['channels']) => void; toggleEvent: (key: keyof NotificationSettings['events']) => void }) { return (
            <>
              <section className="panel settings-panel"><SectionHeader eyebrow="Каналы" title="Куда отправлять" /><div className="channel-grid"><article><span><Mail size={20} /></span><div><strong>Email</strong><small>{integrationStatus?.email ? 'Сводки и критичные события' : 'Сначала подключите Resend'}</small></div><Toggle label="Email" disabled={!integrationStatus?.email} checked={Boolean(integrationStatus?.email && state.settings.notifications.channels.email)} onChange={() => toggleChannel('email')} /></article><article><span><Send size={20} /></span><div><strong>Telegram</strong><small>{integrationStatus?.telegramCommon ? `${integrationStatus.telegramCommonTitle || 'Общий чат'} · личных адресатов: ${integrationStatus.telegramBoundUsers ?? state.settings.users.filter((user) => user.telegramChatId).length}` : 'Сначала подключите бота и общий чат'}</small></div><Toggle label="Telegram" disabled={!integrationStatus?.telegramCommon} checked={Boolean(integrationStatus?.telegramCommon && state.settings.notifications.channels.telegram)} onChange={() => toggleChannel('telegram')} /></article><article><span><Globe2 size={20} /></span><div><strong>В браузере</strong><small>Центр уведомлений ИКИОМА ОС</small></div><Toggle label="В браузере" checked={state.settings.notifications.channels.browser} onChange={() => toggleChannel('browser')} /></article></div></section>
              <section className="panel settings-panel"><SectionHeader eyebrow="Правила" title="О каких событиях сообщать" /><div className="settings-list">{(Object.keys(eventLabels) as Array<keyof NotificationSettings['events']>).map((event) => <div className="settings-list__row" key={event}><span><strong>{eventLabels[event].title}</strong><small>{eventLabels[event].text}</small></span><Toggle label={eventLabels[event].title} checked={state.settings.notifications.events[event]} onChange={() => toggleEvent(event)} /></div>)}</div></section>
            </>
); }
