# Data model

Generated from `apps/api/prisma/schema.prisma` by `pnpm docs:erd`. 76 tables in 11 areas. Lists of related rows and timestamps are left out.

Rules the database itself enforces, in `prisma/migrations/20260101000100_ledger_guards`:

- a journal entry can only be posted when it balances, has two or more lines and falls in an open period
- a posted entry and its lines cannot be changed or deleted; a reversal is a new entry that points back at it
- the activity log, sign-in log, document access log and document versions can only be added to

## Identity and access

```mermaid
erDiagram
  User ||--o{ UserRole : user
  Role ||--o{ UserRole : role
  Role ||--o{ RolePermission : role
  Permission ||--o{ RolePermission : permission
  User ||--o{ Session : user
  User ||--o{ RecoveryCode : user
  User ||--o{ PasswordResetToken : user
  User |o--o{ LoginEvent : user
  User |o--o{ ActivityLog : user
  User {
    String id PK
    String email UK
    String passwordHash
    String firstName
    String lastName
    UserStatus status
    Boolean mustChangePassword
    Int failedLogins
    DateTime lockedUntil
    DateTime lastLoginAt
    String totpSecret
    String totpPendingSecret
    DateTime totpEnabledAt
    Int totpLastStep
  }
  Role {
    String id PK
    String key UK
    String name
    String description
    Boolean isSystem
  }
  Permission {
    String id PK
    String key UK
    String module
    String description
  }
  UserRole {
    String userId FK
    String roleId FK
  }
  RolePermission {
    String roleId FK
    String permissionId FK
  }
  Session {
    String id PK
    String userId FK
    String tokenHash UK
    String previousHash UK
    String ip
    String userAgent
    DateTime lastUsedAt
    DateTime expiresAt
    DateTime revokedAt
    String revokeReason
  }
  RecoveryCode {
    String id PK
    String userId FK
    String codeHash
    DateTime usedAt
  }
  PasswordResetToken {
    String id PK
    String userId FK
    String tokenHash UK
    DateTime expiresAt
    DateTime usedAt
  }
  LoginEvent {
    String id PK
    String userId FK
    String email
    Boolean success
    String reason
    String ip
    String userAgent
  }
  ActivityLog {
    String id PK
    String userId FK
    String module
    String action
    String entityType
    String entityId
    String clientId
    String summary
    Json changes
    String ip
  }
  SystemSetting {
    String key PK
    Json value
    String updatedBy
  }
  Sequence {
    String key PK
    Int next
  }
```

## Clients

Also linked to: User.

```mermaid
erDiagram
  User |o--o{ Client : relationshipManager
  Client ||--o{ ClientContact : client
  Client ||--o{ Communication : client
  User ||--o{ Communication : user
  Client ||--o{ ClientNote : client
  User ||--o{ ClientNote : user
  Client {
    String id PK
    String code UK
    ClientType type
    String name
    ClientStatus status
    ClientTier tier
    String industry
    String email
    String phone
    String address
    String city
    String state
    String registrationNumber
    DateTime incorporationDate
    String tin
    String vatNumber
    String taxOffice
    Int yearEndMonth
    String billingEmail
    String billingAddress
    Int paymentTermsDays
    String relationshipManagerId FK
    DateTime archivedAt
  }
  ClientContact {
    String id PK
    String clientId FK
    String name
    String position
    String email
    String phone
    Boolean isPrimary
  }
  Communication {
    String id PK
    String clientId FK
    String userId FK
    CommunicationType type
    String subject
    String body
    DateTime occurredAt
  }
  ClientNote {
    String id PK
    String clientId FK
    String userId FK
    String body
  }
```

## Engagements

Also linked to: Client, Invoice, User.

```mermaid
erDiagram
  Client ||--o{ Engagement : client
  User ||--o{ Engagement : partner
  Engagement ||--o{ EngagementMember : engagement
  User ||--o{ EngagementMember : user
  Engagement ||--o{ Project : engagement
  Engagement ||--o{ Milestone : engagement
  Engagement |o--o{ Task : engagement
  Project |o--o{ Task : project
  User |o--o{ Task : assignee
  User ||--o{ Task : createdBy
  User ||--o{ TimeEntry : user
  Engagement |o--o{ TimeEntry : engagement
  Task |o--o{ TimeEntry : task
  Invoice |o--o{ TimeEntry : invoice
  User ||--o{ Comment : user
  Engagement |o--o{ Comment : engagement
  Task |o--o{ Comment : task
  Comment ||--o{ CommentMention : comment
  User ||--o{ CommentMention : user
  Engagement {
    String id PK
    String code UK
    String clientId FK
    String name
    ServiceType serviceType
    EngagementStatus status
    String description
    String partnerId FK
    DateTime startDate
    DateTime endDate
    Decimal budgetHours
    Decimal budgetCost
    Decimal feeAmount
  }
  EngagementMember {
    String engagementId FK
    String userId FK
    String roleTitle
    Decimal billRate
  }
  Project {
    String id PK
    String engagementId FK
    String name
    EngagementStatus status
    DateTime startDate
    DateTime endDate
  }
  Milestone {
    String id PK
    String engagementId FK
    String name
    DateTime dueDate
    DateTime completedAt
  }
  Task {
    String id PK
    String engagementId FK
    String projectId FK
    String title
    String description
    TaskStatus status
    Priority priority
    String assigneeId FK
    String createdById FK
    DateTime dueDate
    Decimal estimatedHours
    DateTime completedAt
  }
  TimeEntry {
    String id PK
    String userId FK
    String engagementId FK
    String taskId FK
    DateTime date
    Decimal hours
    Boolean billable
    String description
    Decimal billRate
    Decimal costRate
    TimeStatus status
    String approvedById
    String invoiceId FK
  }
  Comment {
    String id PK
    String userId FK
    String engagementId FK
    String taskId FK
    String body
  }
  CommentMention {
    String commentId FK
    String userId FK
  }
```

## Ledger

Also linked to: User.

```mermaid
erDiagram
  FiscalYear ||--o{ AccountingPeriod : fiscalYear
  Account |o--o{ Account : parent
  AccountingPeriod ||--o{ JournalEntry : period
  User ||--o{ JournalEntry : createdBy
  User |o--o{ JournalEntry : postedBy
  JournalEntry |o--o| JournalEntry : reversalOf
  JournalEntry ||--o{ JournalLine : entry
  Account ||--o{ JournalLine : account
  Account ||--o| BankAccount : account
  BankAccount ||--o{ BankStatementLine : bankAccount
  JournalLine |o--o| BankStatementLine : journalLine
  BankReconciliation |o--o{ BankStatementLine : reconciliation
  BankAccount ||--o{ BankReconciliation : bankAccount
  FiscalYear {
    String id PK
    String name UK
    DateTime startDate UK
    DateTime endDate UK
    DateTime closedAt
  }
  AccountingPeriod {
    String id PK
    String fiscalYearId FK
    String name UK
    DateTime startDate UK
    DateTime endDate UK
    PeriodStatus status
    DateTime closedAt
  }
  Account {
    String id PK
    String code UK
    String name
    AccountType type
    String category
    String description
    CashFlowCategory cashFlow
    String parentId FK
    Boolean isActive
    Boolean isSystem
  }
  JournalEntry {
    String id PK
    String number UK
    DateTime date
    String periodId FK
    JournalType type
    JournalStatus status
    String description
    String reference
    String sourceType
    String sourceId
    String createdById FK
    String postedById FK
    DateTime postedAt
    String reversalOfId FK
  }
  JournalLine {
    String id PK
    String entryId FK
    Int lineNo
    String accountId FK
    String description
    Decimal debit
    Decimal credit
  }
  BankAccount {
    String id PK
    String accountId FK
    String bankName
    String accountName
    String accountNumber
    Boolean isActive
  }
  BankStatementLine {
    String id PK
    String bankAccountId FK
    DateTime date
    String description
    String reference
    Decimal amount
    String journalLineId FK
    DateTime matchedAt
    String matchedById
    String reconciliationId FK
  }
  BankReconciliation {
    String id PK
    String bankAccountId FK
    DateTime statementDate
    Decimal statementBalance
    Decimal ledgerBalance
    Decimal outstanding
    String completedById
    DateTime completedAt
  }
  StatementPackage {
    String id PK
    String title
    DateTime startDate
    DateTime endDate
    Json snapshot
    StatementStatus status
    String submittedById
    DateTime submittedAt
    String decidedById
    DateTime decidedAt
    String decisionNote
  }
```

## Payables

Also linked to: Account, BankAccount, Engagement, User.

```mermaid
erDiagram
  Vendor ||--o{ Bill : vendor
  Bill ||--o{ BillItem : bill
  Account ||--o{ BillItem : account
  Bill ||--o{ BillPayment : bill
  BankAccount ||--o{ BillPayment : bankAccount
  Account ||--o{ Expense : account
  BankAccount ||--o{ Expense : bankAccount
  Engagement |o--o{ Expense : engagement
  User ||--o{ Expense : createdBy
  Vendor {
    String id PK
    String name UK
    String email
    String phone
    String address
    String tin
    Boolean isActive
  }
  Bill {
    String id PK
    String number UK
    String vendorId FK
    String vendorRef
    DateTime issueDate
    DateTime dueDate
    BillStatus status
    Decimal subtotal
    Decimal taxTotal
    Decimal total
    Decimal amountPaid
    String createdById
    String approvedById
    String journalEntryId
  }
  BillItem {
    String id PK
    String billId FK
    String accountId FK
    String description
    Decimal amount
    Decimal taxRate
    Decimal taxAmount
  }
  BillPayment {
    String id PK
    String billId FK
    String bankAccountId FK
    DateTime date
    Decimal amount
    Decimal whtAmount
    String reference
    String journalEntryId
    DateTime reversedAt
    String createdById
  }
  Expense {
    String id PK
    String number UK
    DateTime date
    String accountId FK
    String bankAccountId FK
    String engagementId FK
    String description
    Decimal amount
    ExpenseStatus status
    String createdById FK
    String decidedById
    DateTime decidedAt
    String journalEntryId
  }
```

## Billing

Also linked to: BankAccount, Client, Engagement.

```mermaid
erDiagram
  Client ||--o{ Invoice : client
  Engagement |o--o{ Invoice : engagement
  RecurringInvoice |o--o{ Invoice : recurring
  Invoice ||--o{ InvoiceItem : invoice
  Client ||--o{ RecurringInvoice : client
  Engagement |o--o{ RecurringInvoice : engagement
  Client ||--o{ Payment : client
  Invoice ||--o{ Payment : invoice
  BankAccount ||--o{ Payment : bankAccount
  Invoice ||--o{ CreditNote : invoice
  Invoice {
    String id PK
    String number UK
    String clientId FK
    String engagementId FK
    String recurringId FK
    InvoiceStatus status
    DateTime issueDate
    DateTime dueDate
    Decimal subtotal
    Decimal discountTotal
    Decimal taxTotal
    Decimal total
    Decimal amountPaid
    Decimal amountCredited
    Decimal balance
    String notes
    String journalEntryId
    String createdById
    DateTime issuedAt
  }
  InvoiceItem {
    String id PK
    String invoiceId FK
    Int lineNo
    String description
    Decimal quantity
    Decimal unitPrice
    Decimal discountPct
    Decimal taxRate
    Decimal netAmount
    Decimal taxAmount
  }
  RecurringInvoice {
    String id PK
    String clientId FK
    String engagementId FK
    String name
    Frequency frequency
    DateTime nextRunDate
    DateTime endDate
    Boolean autoIssue
    Boolean isActive
    Json items
    String notes
    String createdById
  }
  Payment {
    String id PK
    String number UK
    String clientId FK
    String invoiceId FK
    String bankAccountId FK
    DateTime date
    Decimal amount
    Decimal whtAmount
    PaymentMethod method
    String reference
    String journalEntryId
    DateTime reversedAt
    String createdById
  }
  CreditNote {
    String id PK
    String number UK
    String invoiceId FK
    DateTime date
    Decimal netAmount
    Decimal taxAmount
    Decimal total
    String reason
    String journalEntryId
    String createdById
  }
```

## Tax

Also linked to: Client, Engagement, User.

```mermaid
erDiagram
  Client ||--o{ TaxRecord : client
  Engagement |o--o{ TaxRecord : engagement
  User |o--o{ TaxRecord : preparer
  TaxRecord ||--o{ TaxComputation : taxRecord
  TaxRuleSet ||--o{ TaxComputation : ruleSet
  TaxRecord ||--o{ TaxPayment : taxRecord
  TaxRecord ||--o{ TaxAssessment : taxRecord
  TaxRuleSet {
    String id PK
    TaxType taxType
    Int version
    String name
    DateTime effectiveFrom
    DateTime effectiveTo
    RuleStatus status
    Json config
    String source
    String verifiedById
    DateTime verifiedAt
  }
  TaxObligation {
    String id PK
    TaxType taxType
    String name UK
    Frequency frequency
    Int dueMonths
    Int dueDay
    Boolean isActive
  }
  TaxRecord {
    String id PK
    String clientId FK
    String engagementId FK
    TaxType taxType
    String period
    DateTime periodStart
    DateTime periodEnd
    DateTime dueDate
    TaxStatus status
    Decimal taxDue
    Decimal amountPaid
    String preparerId FK
    DateTime filedAt
    String filingRef
    String notes
  }
  TaxComputation {
    String id PK
    String taxRecordId FK
    String ruleSetId FK
    Json inputs
    Json result
    Decimal taxDue
    ComputationStatus status
    String preparedById
    String reviewedById
    DateTime reviewedAt
    String reviewNote
  }
  TaxPayment {
    String id PK
    String taxRecordId FK
    DateTime date
    Decimal amount
    String reference
    String createdById
  }
  TaxAssessment {
    String id PK
    String taxRecordId FK
    String reference
    DateTime receivedDate
    DateTime objectionDeadline
    Decimal amount
    AssessmentStatus status
    String notes
  }
```

## Audit and assurance

Also linked to: Engagement, User.

```mermaid
erDiagram
  Engagement ||--o| AuditEngagement : engagement
  AuditEngagement ||--o{ AuditChecklistItem : audit
  AuditEngagement ||--o{ AuditRisk : audit
  AuditEngagement ||--o{ WorkingPaper : audit
  User ||--o{ WorkingPaper : preparer
  User |o--o{ WorkingPaper : reviewer
  AuditEngagement ||--o{ AuditFinding : audit
  AuditFinding ||--o{ CorrectiveAction : finding
  AuditEngagement {
    String id PK
    String engagementId FK
    String framework
    DateTime periodEnd
    AuditStage stage
    String scope
    String strategy
    Decimal materiality
    Decimal performanceMateriality
    String opinion
    String conclusion
    DateTime completedAt
    String completedById
  }
  AuditChecklistItem {
    String id PK
    String auditId FK
    String section
    String procedure
    ChecklistStatus status
    String note
    String completedById
    DateTime completedAt
    Int sortOrder
  }
  AuditRisk {
    String id PK
    String auditId FK
    String area
    String assertion
    String description
    RiskLevel inherent
    RiskLevel control
    String response
  }
  WorkingPaper {
    String id PK
    String auditId FK
    String reference
    String title
    String objective
    String workDone
    String conclusion
    PaperStatus status
    String preparerId FK
    String reviewerId FK
    String reviewNote
    DateTime reviewedAt
  }
  AuditFinding {
    String id PK
    String auditId FK
    String title
    RiskLevel severity
    String condition
    String effect
    String recommendation
    String managementResponse
    FindingStatus status
  }
  CorrectiveAction {
    String id PK
    String findingId FK
    String action
    String owner
    DateTime dueDate
    ActionStatus status
    DateTime completedAt
  }
```

## People

Also linked to: User.

```mermaid
erDiagram
  Department |o--o{ JobTitle : department
  User |o--o| Employee : user
  Department |o--o{ Employee : department
  JobTitle |o--o{ Employee : jobTitle
  Employee |o--o{ Employee : manager
  Employee ||--o{ Attendance : employee
  Employee ||--o{ LeaveRequest : employee
  Employee ||--o{ PerformanceReview : employee
  Employee ||--o{ OnboardingItem : employee
  PayrollRun ||--o{ PayrollRecord : run
  Employee ||--o{ PayrollRecord : employee
  Department {
    String id PK
    String name UK
  }
  JobTitle {
    String id PK
    String name UK
    String departmentId FK
  }
  Employee {
    String id PK
    String number UK
    String userId FK
    String firstName
    String lastName
    String email UK
    String phone
    String address
    String departmentId FK
    String jobTitleId FK
    String managerId FK
    EmploymentType employmentType
    EmployeeStatus status
    DateTime hireDate
    DateTime exitDate
    Int annualLeaveDays
    Decimal basicSalary
    Decimal allowances
    Decimal annualRent
    Decimal hourlyCost
    String bankDetailsEnc
    String taxIdEnc
  }
  Attendance {
    String id PK
    String employeeId FK
    DateTime date
    AttendanceStatus status
    DateTime clockIn
    DateTime clockOut
  }
  LeaveRequest {
    String id PK
    String employeeId FK
    String type
    DateTime startDate
    DateTime endDate
    Int days
    String reason
    LeaveStatus status
    String decidedById
    DateTime decidedAt
  }
  PerformanceReview {
    String id PK
    String employeeId FK
    String reviewerId
    String period
    Int rating
    String strengths
    String improvements
    String goals
  }
  OnboardingItem {
    String id PK
    String employeeId FK
    String title
    DateTime completedAt
  }
  PayrollRun {
    String id PK
    String period UK
    DateTime payDate
    PayrollStatus status
    String createdById
    String approvedById
    String journalEntryId
    String paymentEntryId
  }
  PayrollRecord {
    String id PK
    String runId FK
    String employeeId FK
    Decimal basic
    Decimal allowances
    Decimal gross
    Decimal pensionEmployee
    Decimal pensionEmployer
    Decimal paye
    Decimal otherDeductions
    Decimal net
  }
```

## Documents

Also linked to: Client, Employee, Engagement, TaxRecord, User, WorkingPaper.

```mermaid
erDiagram
  DocumentFolder |o--o{ DocumentFolder : parent
  Client |o--o{ DocumentFolder : client
  Engagement |o--o{ DocumentFolder : engagement
  DocumentFolder |o--o{ Document : folder
  Client |o--o{ Document : client
  Engagement |o--o{ Document : engagement
  Employee |o--o{ Document : employee
  WorkingPaper |o--o{ Document : workingPaper
  TaxRecord |o--o{ Document : taxRecord
  Document ||--o{ DocumentVersion : document
  User ||--o{ DocumentVersion : uploadedBy
  Document ||--o{ DocumentGrant : document
  User ||--o{ DocumentGrant : user
  Document ||--o{ DocumentAccessLog : document
  User ||--o{ DocumentAccessLog : user
  DocumentFolder {
    String id PK
    String name
    String parentId FK
    String clientId FK
    String engagementId FK
  }
  Document {
    String id PK
    String name
    String category
    DocumentStatus status
    Boolean restricted
    DateTime expiresAt
    String folderId FK
    String clientId FK
    String engagementId FK
    String employeeId FK
    String workingPaperId FK
    String taxRecordId FK
    String createdById
    String decidedById
    DateTime decidedAt
    DateTime deletedAt
  }
  DocumentVersion {
    String id PK
    String documentId FK
    Int version
    String fileName
    String storageKey UK
    String mimeType
    Int size
    String sha256
    String uploadedById FK
  }
  DocumentGrant {
    String documentId FK
    String userId FK
  }
  DocumentAccessLog {
    String id PK
    String documentId FK
    String userId FK
    Int version
    String action
    String ip
  }
```

## Communication and automation

Also linked to: User.

```mermaid
erDiagram
  User ||--o{ Notification : user
  User ||--o{ NotificationPreference : user
  User ||--o{ Announcement : author
  AutomationRule ||--o{ AutomationRun : rule
  Notification {
    String id PK
    String userId FK
    String type
    String title
    String body
    String link
    String dedupeKey
    DateTime readAt
  }
  NotificationPreference {
    String userId FK
    String type
    Boolean inApp
    Boolean email
  }
  Announcement {
    String id PK
    String authorId FK
    String title
    String body
    Boolean pinned
    DateTime expiresAt
  }
  EmailMessage {
    String id PK
    String to
    String subject
    String body
    EmailStatus status
    String dedupeKey UK
    String error
    DateTime sentAt
  }
  AutomationRule {
    String id PK
    String key UK
    String name
    String description
    Boolean enabled
    Json config
  }
  AutomationRun {
    String id PK
    String ruleId FK
    RunStatus status
    Int affected
    String error
    DateTime startedAt
    DateTime finishedAt
  }
  BackupRun {
    String id PK
    RunStatus status
    String trigger
    String storageKey
    Int size
    String sha256
    String error
    DateTime startedAt
    DateTime finishedAt
  }
```
