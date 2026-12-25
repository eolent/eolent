# Translation glossary

> Status: v0.1, 2026-12-25. Machine draft by Claude, **unreviewed** (see [languages.md](languages.md)). Part of the plan for more languages ([strategy LANGUAGES-PLAN.md](https://github.com/eolent/strategy/blob/main/LANGUAGES-PLAN.md), step L1). The Czech column is the wording the product already uses.

The same word is used for the same thing in every module, screen and message of a language. A translation of Eolent text uses this table; a term that is missing is added here first, in the pull request that needs it. Where a language has two common words, the table names the one to use everywhere, and it is the one that the language's own Microsoft and Atlassian products use when the term is a software term.

Rules that go with the table:

- **Keep as they are, in every language:** Eolent, Parties, Party checks, Rates, Payments, Approvals, CRM, Helpdesk, Branchyard, the names of the protocols and files (OIDC, JWT, ICU, Excel, PDF, ARES, VIES, CNB, ECB), permission names and error codes, and anything inside `{braces}`.
- **Politeness.** Formal address where the language has one: *Sie* (German), *usted* (Spanish), *vous* (French), *Lei* (Italian), *você* (Portuguese, Brazil), *Państwo*/imperative buttons (Polish), *u* (Dutch), *vy* (Czech and Slovak); Japanese in polite form (です・ます); Chinese without address forms.
- **Buttons** are verbs in the infinitive or imperative that the language uses for buttons (German infinitive, Spanish and French infinitive or imperative as in the table, Japanese noun form), and the same word is used for the same action everywhere.
- **Numbers, dates and currencies** are never written into a message: the message takes an argument and the client formats it for the culture.
- **Plurals** use the forms the language needs: the check refuses a Polish plural without `few` and `many`, and a Czech or Slovak one without `few`.

| English | cs | de | es | fr | it | pt-BR | pl | nl | sk | ja | zh-Hans |
|---|---|---|---|---|---|---|---|---|---|---|---|
| tenant | tenant | Mandant | inquilino | locataire | tenant | locatário | dzierżawca | tenant | tenant | テナント | 租户 |
| user | uživatel | Benutzer | usuario | utilisateur | utente | usuário | użytkownik | gebruiker | používateľ | ユーザー | 用户 |
| role | role | Rolle | rol | rôle | ruolo | função | rola | rol | rola | ロール | 角色 |
| permission | oprávnění | Berechtigung | permiso | autorisation | autorizzazione | permissão | uprawnienie | machtiging | oprávnenie | 権限 | 权限 |
| administrator | administrátor | Administrator | administrador | administrateur | amministratore | administrador | administrator | beheerder | administrátor | 管理者 | 管理员 |
| platform operator (host operator) | správce platformy | Plattformbetreiber | operador de la plataforma | opérateur de la plateforme | operatore della piattaforma | operador da plataforma | operator platformy | platformbeheerder | prevádzkovateľ platformy | プラットフォーム運営者 | 平台运营方 |
| record | záznam | Datensatz | registro | enregistrement | record | registro | rekord | record | záznam | レコード | 记录 |
| list | seznam | Liste | lista | liste | elenco | lista | lista | lijst | zoznam | 一覧 | 列表 |
| filter | filtr | Filter | filtro | filtre | filtro | filtro | filtr | filter | filter | フィルター | 筛选器 |
| search | hledat | Suchen | Buscar | Rechercher | Cerca | Pesquisar | Szukaj | Zoeken | Hľadať | 検索 | 搜索 |
| sort | řazení | Sortieren | Ordenar | Trier | Ordina | Classificar | Sortuj | Sorteren | Zoradiť | 並べ替え | 排序 |
| save | uložit | Speichern | Guardar | Enregistrer | Salva | Salvar | Zapisz | Opslaan | Uložiť | 保存 | 保存 |
| cancel | zrušit | Abbrechen | Cancelar | Annuler | Annulla | Cancelar | Anuluj | Annuleren | Zrušiť | キャンセル | 取消 |
| delete | smazat | Löschen | Eliminar | Supprimer | Elimina | Excluir | Usuń | Verwijderen | Odstrániť | 削除 | 删除 |
| undo | vrátit zpět | Rückgängig machen | Deshacer | Annuler l'action | Ripristina | Desfazer | Cofnij | Ongedaan maken | Vrátiť späť | 元に戻す | 撤销 |
| edit | upravit | Bearbeiten | Editar | Modifier | Modifica | Editar | Edytuj | Bewerken | Upraviť | 編集 | 编辑 |
| create | vytvořit | Erstellen | Crear | Créer | Crea | Criar | Utwórz | Maken | Vytvoriť | 作成 | 创建 |
| add | přidat | Hinzufügen | Añadir | Ajouter | Aggiungi | Adicionar | Dodaj | Toevoegen | Pridať | 追加 | 添加 |
| close | zavřít | Schließen | Cerrar | Fermer | Chiudi | Fechar | Zamknij | Sluiten | Zavrieť | 閉じる | 关闭 |
| export | exportovat | Exportieren | Exportar | Exporter | Esporta | Exportar | Eksportuj | Exporteren | Exportovať | エクスポート | 导出 |
| import | importovat | Importieren | Importar | Importer | Importa | Importar | Importuj | Importeren | Importovať | インポート | 导入 |
| sign in | přihlásit se | Anmelden | Iniciar sesión | Se connecter | Accedi | Entrar | Zaloguj się | Aanmelden | Prihlásiť sa | サインイン | 登录 |
| sign out | odhlásit se | Abmelden | Cerrar sesión | Se déconnecter | Esci | Sair | Wyloguj się | Afmelden | Odhlásiť sa | サインアウト | 退出登录 |
| settings | nastavení | Einstellungen | Configuración | Paramètres | Impostazioni | Configurações | Ustawienia | Instellingen | Nastavenia | 設定 | 设置 |
| administration (menu) | správa | Verwaltung | Administración | Administration | Amministrazione | Administração | Administracja | Beheer | Správa | 管理 | 管理 |
| audit log | auditní záznam | Audit-Protokoll | Registro de auditoría | Journal d'audit | Registro di audit | Log de auditoria | Dziennik audytu | Auditlogboek | Protokol auditu | 監査ログ | 审计日志 |
| audit entry | záznam auditu | Audit-Eintrag | Entrada de auditoría | Entrée d'audit | Voce di audit | Entrada de auditoria | Wpis audytu | Auditvermelding | Záznam auditu | 監査エントリ | 审计条目 |
| job (background job) | úloha | Hintergrundauftrag | tarea | tâche | attività | tarefa | zadanie | taak | úloha | ジョブ | 作业 |
| webhook | webhook | Webhook | webhook | webhook | webhook | webhook | webhook | webhook | webhook | Webhook | Webhook |
| invoice | faktura | Rechnung | factura | facture | fattura | fatura | faktura | factuur | faktúra | 請求書 | 发票 |
| seller | prodávající | Verkäufer | vendedor | vendeur | venditore | vendedor | sprzedawca | verkoper | predávajúci | 販売者 | 卖方 |
| customer (on an invoice) | odběratel | Kunde | cliente | client | cliente | cliente | nabywca | klant | odberateľ | 顧客 | 客户 |
| number series | číselná řada | Nummernkreis | serie de numeración | série de numérotation | serie di numerazione | série de numeração | seria numeracji | nummerreeks | číselný rad | 採番ルール | 编号序列 |
| VAT | DPH | MwSt. | IVA | TVA | IVA | IVA | VAT | btw | DPH | 付加価値税 (VAT) | 增值税 |
| tax rate | daňová sazba | Steuersatz | tipo impositivo | taux de taxe | aliquota | alíquota | stawka podatku | belastingtarief | daňová sadzba | 税率 | 税率 |
| payment | platba | Zahlung | pago | paiement | pagamento | pagamento | płatność | betaling | platba | 支払い | 付款 |
| exchange rate | kurz | Wechselkurs | tipo de cambio | taux de change | tasso di cambio | taxa de câmbio | kurs walutowy | wisselkoers | výmenný kurz | 為替レート | 汇率 |
| currency | měna | Währung | moneda | devise | valuta | moeda | waluta | valuta | mena | 通貨 | 货币 |
| company | firma | Unternehmen | empresa | entreprise | azienda | empresa | firma | bedrijf | firma | 会社 | 公司 |
| person | osoba | Person | persona | personne | persona | pessoa | osoba | persoon | osoba | 個人 | 个人 |
| membership (person in a company) | členství | Zugehörigkeit | pertenencia | rattachement | appartenenza | vínculo | przynależność | lidmaatschap | členstvo | 所属 | 隶属关系 |
| deal (CRM) | obchod | Deal | negocio | affaire | trattativa | negócio | transakcja | deal | obchod | 案件 | 商机 |
| lead (CRM) | lead | Lead | cliente potencial | prospect | lead | lead | lead | lead | lead | リード | 线索 |
| ticket (Helpdesk) | tiket | Ticket | ticket | ticket | ticket | ticket | zgłoszenie | ticket | tiket | チケット | 工单 |
| knowledge base | znalostní báze | Wissensdatenbank | base de conocimientos | base de connaissances | base di conoscenza | base de conhecimento | baza wiedzy | kennisbank | znalostná báza | ナレッジベース | 知识库 |
| approval | schválení | Genehmigung | aprobación | approbation | approvazione | aprovação | zatwierdzenie | goedkeuring | schválenie | 承認 | 审批 |
| approval flow | postup schvalování | Genehmigungsablauf | flujo de aprobación | circuit d'approbation | flusso di approvazione | fluxo de aprovação | proces zatwierdzania | goedkeuringsworkflow | postup schvaľovania | 承認フロー | 审批流程 |
| step | krok | Schritt | paso | étape | passaggio | etapa | krok | stap | krok | ステップ | 步骤 |
| deadline | lhůta | Frist | plazo | délai | scadenza | prazo | termin | termijn | lehota | 期限 | 截止日期 |
| reminder | připomenutí | Erinnerung | recordatorio | rappel | promemoria | lembrete | przypomnienie | herinnering | pripomienka | リマインダー | 提醒 |
| delegation | delegování | Delegierung | delegación | délégation | delega | delegação | delegowanie | delegatie | delegovanie | 委任 | 委派 |
| comment | komentář | Kommentar | comentario | commentaire | commento | comentário | komentarz | opmerking | komentár | コメント | 评论 |
| attachment (file on a record) | příloha | Anhang | archivo adjunto | pièce jointe | allegato | anexo | załącznik | bijlage | príloha | 添付ファイル | 附件 |
| status | stav | Status | estado | statut | stato | status | status | status | stav | ステータス | 状态 |
| draft (invoice state) | koncept | Entwurf | borrador | brouillon | bozza | rascunho | szkic | concept | koncept | 下書き | 草稿 |
| confirmed (invoice state) | potvrzená | bestätigt | confirmada | confirmée | confermata | confirmada | zatwierdzona | bevestigd | potvrdená | 確定済み | 已确认 |
| date | datum | Datum | fecha | date | data | data | data | datum | dátum | 日付 | 日期 |
| amount | částka | Betrag | importe | montant | importo | valor | kwota | bedrag | suma | 金額 | 金额 |
| total | celkem | Gesamt | total | total | totale | total | razem | totaal | spolu | 合計 | 合计 |
| required (field) | povinné | Pflichtfeld | obligatorio | obligatoire | obbligatorio | obrigatório | wymagane | verplicht | povinné | 必須 | 必填 |
| error | chyba | Fehler | error | erreur | errore | erro | błąd | fout | chyba | エラー | 错误 |
| loading | načítání | Wird geladen | Cargando | Chargement | Caricamento | Carregando | Ładowanie | Laden | Načítava sa | 読み込み中 | 正在加载 |
| no access | bez přístupu | Kein Zugriff | Sin acceso | Aucun accès | Nessun accesso | Sem acesso | Brak dostępu | Geen toegang | Bez prístupu | アクセス権がありません | 无访问权限 |
| name | název | Name | Nombre | Nom | Nome | Nome | Nazwa | Naam | Názov | 名前 | 名称 |
| e-mail | e-mail | E-Mail | Correo electrónico | E-mail | E-mail | E-mail | E-mail | E-mail | E-mail | メール | 电子邮件 |
| phone | telefon | Telefon | Teléfono | Téléphone | Telefono | Telefone | Telefon | Telefoon | Telefón | 電話 | 电话 |
| address | adresa | Adresse | Dirección | Adresse | Indirizzo | Endereço | Adres | Adres | Adresa | 住所 | 地址 |
| tag | štítek | Tag | Etiqueta | Étiquette | Tag | Etiqueta | Tag | Tag | Štítok | タグ | 标签 |
| team | tým | Team | Equipo | Équipe | Team | Equipe | Zespół | Team | Tím | チーム | 团队 |
| business hours | pracovní doba | Geschäftszeiten | Horario laboral | Heures ouvrables | Orario di lavoro | Horário comercial | Godziny pracy | Kantooruren | Pracovný čas | 営業時間 | 工作时间 |
| report | přehled | Bericht | Informe | Rapport | Report | Relatório | Raport | Rapport | Prehľad | レポート | 报表 |
| load more | načíst další | Mehr laden | Cargar más | Charger plus | Carica altro | Carregar mais | Załaduj więcej | Meer laden | Načítať viac | さらに読み込む | 加载更多 |
| yes / no | ano / ne | Ja / Nein | Sí / No | Oui / Non | Sì / No | Sim / Não | Tak / Nie | Ja / Nee | Áno / Nie | はい / いいえ | 是 / 否 |

## Terms the platform translations chose that the table above does not have (L4, to confirm in review)

These were decided while translating the platform messages. A native reviewer confirms or changes them here first; the files follow.

- **host** (the level above tenants: host jobs, host settings, host webhooks): rendered as "platform" in most languages (de Plattform-, es plataforma, fr plateforme, pt-BR plataforma, pl platforma, ja プラットフォーム, zh-Hans 平台), but `nl` keeps "Host" and `sk` uses "hostiteľ", and `it` mixes "piattaforma" with "Host". One word per language is to be settled.
- **slug** (the short name of a tenant or application): kept as "slug" in most languages (es identificador corto, ja スラッグ, zh-Hans 标识名).
- **department**: fr service, it reparto.
- **Everyone** (the role of everybody who can sign in): mostly translated (de Jeder, fr Tout le monde, it Tutti, nl Iedereen, zh-Hans 所有人), kept in English in es and ja.
- **tenant in Polish**: the glossary word "dzierżawca" is a person noun and reads oddly in messages such as "this tenant is suspended"; a reviewer may prefer another word.
