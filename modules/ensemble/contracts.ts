/** Shared IO-free contracts. Actor/facts come from trusted adapters, JSON from codec. */
export const FORMAT_VERSION = 2 as const;
export const ARCHIVE_FORMAT = "ensemble-archive/v2" as const;
export type ProjectId = string;
export type ArchiveId = string;
export type ObjectId = string;
export type SessionId = string;
export type CommitId = string;
export type Digest = string;
export type Actor = {
    readonly kind: "owner";
    readonly ownerId: string;
    readonly hostAuthorityId: string;
    readonly channel: "authenticated-remote";
} | {
    readonly kind: "session";
    readonly sessionId: SessionId;
    readonly rootSessionId: SessionId;
    readonly workspaceRef: string;
    readonly callId: string;
};
export type ActorIdentity = {
    readonly kind: "owner";
    readonly ownerId: string;
    readonly hostAuthorityId: string;
} | {
    readonly kind: "session";
    readonly sessionId: SessionId;
    readonly rootSessionId: SessionId;
};
export function actorIdentity(a: Actor): ActorIdentity {
    return a.kind === "owner" ? {
        kind: "owner", ownerId: a.ownerId, hostAuthorityId: a.hostAuthorityId
    } : {
        kind: "session", sessionId: a.sessionId, rootSessionId: a.rootSessionId
    };
}
export function actorKey(a: Actor | ActorIdentity): string { return a.kind === "owner" ? JSON.stringify(["owner", a.hostAuthorityId, a.ownerId]) : JSON.stringify(["session", a.rootSessionId, a.sessionId]); }
export type ObjectRef = {
    readonly kind: "object";
    readonly object_id: ObjectId;
    readonly object_revision: number;
};
export type Ref = ObjectRef | {
    readonly kind: "source";
    readonly binding_id: string;
    readonly source_handle: string;
    readonly baseline: string;
    readonly selector?: string;
} | {
    readonly kind: "native_event";
    readonly session_id: SessionId;
    readonly event_seq: number;
} | {
    readonly kind: "native_task";
    readonly root_session_id: SessionId;
    readonly task_id: string;
    readonly task_revision: number;
} | {
    readonly kind: "external";
    readonly url: string;
    readonly snapshot_ref?: ObjectRef;
} | {
    readonly kind: "reported";
    readonly statement: string;
    readonly source_label: string;
    readonly supporting_refs: readonly Ref[];
};
export type AuthorityRef = {
    readonly approval_id: string;
};
export type Right = "read" | "open" | "lead" | "member-submit" | "review" | "organize";
export type GrantScope = {
    readonly kind: "project";
} | {
    readonly kind: "invocation";
    readonly invocation_id: ObjectId;
} | {
    readonly kind: "attempt";
    readonly attempt_id: ObjectId;
} | {
    readonly kind: "proposal";
    readonly proposal_ref: ObjectRef;
};
export interface Grant {
    readonly id: string;
    readonly subject: ActorIdentity;
    readonly rights: readonly Right[];
    readonly scope: GrantScope;
    readonly revoked: boolean;
    readonly expires_at?: number;
    readonly delegated_from?: string;
    readonly delegable_rights?: readonly Right[];
}
export interface PolicySnapshot {
    readonly epoch: number;
    readonly grants: readonly Grant[];
    readonly paused: boolean;
    readonly reviewer_reassignments?: readonly ReviewerReassignment[];
}
export interface ReviewerReassignment {
    readonly proposalId: ObjectId;
    readonly findingId: string;
    readonly reviewer: ActorIdentity;
}
export interface GrantRequest {
    readonly subject: ActorIdentity;
    readonly rights: readonly Right[];
    readonly scope: GrantScope;
    readonly expires_at?: number;
    readonly delegable_rights?: readonly Right[];
}
export interface ProjectBinding {
    readonly bindingId: string;
    readonly worldIdentity: string;
    readonly canonicalAddress: string;
    readonly nativeWorkspaceRef: string;
    readonly nativeSessionRef?: string;
    readonly baseline?: string;
    readonly active: boolean;
}
export interface BoundTarget {
    readonly archiveId: ArchiveId;
    readonly projectId: ProjectId;
    readonly bindingId: string;
}
export interface ArchiveHandle {
    readonly archiveId: ArchiveId;
    readonly projectId: ProjectId;
    readonly locator: string;
}
export interface CoverageInput {
    readonly key: string;
    readonly title: string;
    readonly requirement: string;
    readonly required: boolean;
    readonly authority_refs: readonly AuthorityRef[];
    readonly id?: ObjectId;
}
export type CoverageTarget = {
    readonly kind: "request_key";
    readonly key: string;
} | {
    readonly kind: "existing_id";
    readonly id: ObjectId;
};
export interface CriterionInput {
    readonly key: string;
    readonly coverage_targets: readonly CoverageTarget[];
    readonly statement: string;
    readonly critical: boolean;
    readonly method: string;
    readonly id?: ObjectId;
}
export interface Requirements {
    readonly coverage: readonly CoverageInput[];
    readonly criteria: readonly CriterionInput[];
}
export interface OpenPayload extends Requirements {
    readonly title: string;
    readonly goal: string;
    readonly deliverable: string;
    readonly subject: string;
    readonly constraints: string;
    readonly exclusions: string;
}
export type AmendFramePayload = {
    readonly invocation_id: ObjectId;
    readonly rationale: string;
    readonly authority_ref?: AuthorityRef;
} & ({
    readonly group: "goal" | "deliverable" | "subject" | "constraints" | "exclusions";
    readonly value: string;
} | {
    readonly group: "requirements";
    readonly value: Requirements;
});
export interface ContextPlan {
    readonly mode: "fresh" | "fork" | "continue";
    readonly relevance: string;
    readonly exposure: string;
}
export interface RequestedSelection {
    readonly provider: string;
    readonly model: string;
    readonly reasoning_effort?: string;
    readonly preset?: string;
}
export interface PlanAttemptPayload {
    readonly invocation_id: ObjectId;
    readonly question: string;
    readonly baseline_refs: readonly Ref[];
    readonly coverage_ids: readonly ObjectId[];
    readonly difference_or_redundancy: string;
    readonly context_plan: ContextPlan;
    readonly expected_output: string;
    readonly early_slice: string;
    readonly write_scope_claims: readonly string[];
    readonly purpose: "produce" | "review";
    readonly member_id?: SessionId;
    readonly task_ref?: Extract<Ref, {
        kind: "native_task";
    }>;
    readonly requested_selection?: RequestedSelection;
}
export type AttemptProgress = "planned" | "running" | "returned" | "missing" | "superseded";
export type AttemptChange = {
    readonly kind: "progress";
    readonly state: Exclude<AttemptProgress, "superseded">;
    readonly reason: string;
} | {
    readonly kind: "bind";
    readonly member_id: SessionId;
    readonly creation_ref: Ref;
    readonly context_exposure: string;
    readonly task_ref?: Extract<Ref, {
        kind: "native_task";
    }>;
} | {
    readonly kind: "replace";
    readonly member_id: SessionId;
    readonly creation_ref: Ref;
    readonly reason: string;
    readonly context_exposure: string;
    readonly task_ref?: Extract<Ref, {
        kind: "native_task";
    }>;
} | {
    readonly kind: "supersede";
    readonly replacement_attempt_id: ObjectId;
    readonly reason: string;
};
export type ArtifactKind = "research" | "design" | "note" | "evidence" | "attachment" | "imported-original";
export type ArtifactContent = {
    readonly kind: "text";
    readonly media_type: string;
    readonly text: string;
} | {
    readonly kind: "upload";
    readonly upload_id: string;
    readonly digest: Digest;
};
/** action discriminates the operation; kind on create is the artifact's content kind. */
export type ArtifactChange = {
    readonly action: "create";
    readonly kind: ArtifactKind;
    readonly title: string;
    readonly content: ArtifactContent;
    readonly refs: readonly Ref[];
    readonly domains?: readonly ObjectId[];
} | {
    readonly action: "revise";
    readonly target: ObjectRef;
    readonly title: string;
    readonly content: ArtifactContent;
    readonly refs: readonly Ref[];
    readonly reason: string;
} | {
    readonly action: "retire";
    readonly target: ObjectRef;
    readonly reason: string;
} | {
    readonly action: "correct";
    readonly target: ObjectRef;
    readonly content: ArtifactContent;
    readonly reason: string;
    readonly evidence_refs: readonly Ref[];
};
export interface ContributionPayload {
    readonly invocation_id: ObjectId;
    readonly attempt_id: ObjectId;
    readonly summary: string;
    readonly artifact_refs: readonly ObjectRef[];
    readonly evidence_refs: readonly Ref[];
    readonly limitations: string;
    readonly source: {
        readonly kind: "self";
    } | {
        readonly kind: "external";
        readonly label: string;
        readonly refs: readonly Ref[];
    };
    readonly contribution_id?: ObjectId;
}
export interface FindingPayload {
    readonly invocation_id: ObjectId;
    readonly kind: "issue" | "opportunity" | "gap" | "risk" | "question";
    readonly statement: string;
    readonly impact: string;
    readonly evidence_refs: readonly Ref[];
    readonly coverage_ids: readonly ObjectId[];
    readonly options?: readonly string[];
    readonly responsible_member_id?: SessionId;
}
export type Disposition = "accepted" | "rejected" | "revise" | "deferred" | "unresolved";
export interface DecisionPayload {
    readonly invocation_id: ObjectId;
    readonly target: ObjectRef;
    readonly disposition: Disposition;
    readonly reason: string;
    readonly evidence_refs: readonly Ref[];
    readonly consequence: string;
}
export type CheckResult = "passed" | "failed" | "partial" | "not_run" | "unavailable";
export type CheckInput = {
    readonly kind: "execution";
    readonly target: ObjectRef;
    readonly criterion_ids: readonly ObjectId[];
    readonly method: string;
    readonly action: string;
    readonly result: CheckResult;
    readonly evidence_refs: readonly Ref[];
    readonly limits: string;
} | {
    readonly kind: "applicability";
    readonly prior_check: ObjectRef;
    readonly current_target: ObjectRef;
    readonly criterion_ids: readonly ObjectId[];
    readonly scope: string;
    readonly rationale: string;
    readonly impact_refs: readonly Ref[];
} | {
    readonly kind: "resolution";
    readonly target: ObjectRef;
    readonly criterion_ids: readonly ObjectId[];
    readonly conflicting_check_refs: readonly ObjectRef[];
    readonly conclusion: "invalid_observation" | "replaced" | "still_failing";
    readonly replacement_check_refs: readonly ObjectRef[];
    readonly rationale: string;
    readonly evidence_refs: readonly Ref[];
};
export interface ChallengePayload {
    readonly invocation_id: ObjectId;
    readonly target: ObjectRef;
    readonly statement: string;
    readonly contradicting_refs: readonly Ref[];
    readonly impact: string;
}
export interface ResolveChallengePayload {
    readonly invocation_id: ObjectId;
    readonly challenge_id: ObjectId;
    readonly resolution: "upheld" | "dismissed" | "superseded";
    readonly reason: string;
    readonly evidence_refs: readonly Ref[];
    readonly replacement_ref?: ObjectRef;
}
export interface Blocker {
    readonly statement: string;
    readonly coverage_ids: readonly ObjectId[];
    readonly clearing_evidence_refs: readonly Ref[];
}
export interface NextPayload {
    readonly invocation_id: ObjectId;
    readonly action: string;
    readonly intended_result: string;
    readonly owner_id?: SessionId;
    readonly blockers: readonly Blocker[];
}
export interface Completion {
    readonly candidate_ref: ObjectRef;
    readonly coverage: readonly {
        readonly coverage_id: ObjectId;
        readonly decision_refs: readonly ObjectRef[];
        readonly check_refs: readonly ObjectRef[];
    }[];
}
export type LifecyclePayload = {
    readonly invocation_id: ObjectId;
    readonly reason: string;
    readonly evidence_refs: readonly Ref[];
} & ({
    readonly transition: "block" | "resume" | "abandon" | "reopen";
} | {
    readonly transition: "complete";
    readonly completion: Completion;
});
export interface WorkPayloads {
    open: OpenPayload;
    amend_frame: AmendFramePayload;
    plan_attempt: PlanAttemptPayload;
    update_attempt: {
        readonly invocation_id: ObjectId;
        readonly attempt_id: ObjectId;
        readonly change: AttemptChange;
    };
    put_artifact: {
        readonly invocation_id: ObjectId;
        readonly change: ArtifactChange;
    };
    submit_contribution: ContributionPayload;
    record_finding: FindingPayload;
    decide: DecisionPayload;
    set_candidate: {
        readonly invocation_id: ObjectId;
        readonly source_ref: Ref;
        readonly description: string;
        readonly dirty: boolean;
    };
    record_check: {
        readonly invocation_id: ObjectId;
        readonly check: CheckInput;
    };
    record_challenge: ChallengePayload;
    resolve_challenge: ResolveChallengePayload;
    set_next: NextPayload;
    set_lifecycle: LifecyclePayload;
}
export type CommandOf<M> = {
    [K in keyof M & string]: {
        readonly action: K;
        readonly payload: M[K];
    };
}[keyof M & string];
export type WorkCommand = CommandOf<WorkPayloads>;
export const WORK_ACTIONS = ["open", "amend_frame", "plan_attempt", "update_attempt", "put_artifact", "submit_contribution", "record_finding", "decide", "set_candidate", "record_check", "record_challenge", "resolve_challenge", "set_next", "set_lifecycle"] as const;
export interface CoachingPayload {
    readonly invocation_id: ObjectId;
    readonly attempt_id: ObjectId;
    readonly observed_problem: string;
    readonly diagnosis: string;
    readonly instruction: string;
    readonly exposure_refs: readonly Ref[];
    readonly intended_transfer: string;
}
export interface ReflectionPayload {
    readonly invocation_id: ObjectId;
    readonly domain_id: ObjectId;
    readonly title: string;
    readonly problem: string;
    readonly actions_and_evidence: string;
    readonly judgment_change: string;
    readonly limits: string;
    readonly next_test: string;
    readonly fact_refs: readonly Ref[];
    readonly retrospective: boolean;
    readonly reflection_id?: ObjectId;
    readonly amendment?: {
        readonly target: ObjectRef;
        readonly mode: "correct" | "withdraw";
        readonly reason: string;
    };
}
export interface ReviewFinding {
    readonly id?: string;
    readonly statement: string;
    readonly blocking: boolean;
    readonly evidence_refs: readonly Ref[];
}
export interface ReviewPayload {
    readonly invocation_id: ObjectId;
    readonly proposal_ref: ObjectRef;
    readonly verdict: "approve" | "revise" | "reject";
    readonly findings: readonly ReviewFinding[];
    readonly evidence_refs: readonly Ref[];
}
export interface PublishPayload {
    readonly invocation_id: ObjectId;
    readonly proposal_ref: ObjectRef;
    readonly review_refs: readonly ObjectRef[];
}
export interface Applicability {
    readonly task_types: readonly string[];
    readonly interface_versions: readonly string[];
    readonly required_capabilities: readonly string[];
}
export interface LessonPayload {
    readonly invocation_id: ObjectId;
    readonly title: string;
    readonly trigger: string;
    readonly action: string;
    readonly supporting_refs: readonly Ref[];
    readonly counterexamples: string;
    readonly applicability: Applicability;
    readonly invalidation_condition: string;
    readonly lesson_id?: ObjectId;
}
export type LessonStatus = "proposed" | "supported" | "contested" | "retired";
export type Assessment = {
    readonly kind: "application";
    readonly invocation_id: ObjectId;
    readonly attempt_id: ObjectId;
    readonly context: string;
    readonly action_taken: string;
    readonly result: "supports" | "contradicts" | "inconclusive";
    readonly case_kind?: "original" | "unseen" | "counterexample" | "unknown";
    readonly check_refs: readonly ObjectRef[];
    readonly limits: string;
} | {
    readonly kind: "decision";
    readonly status: Exclude<LessonStatus, "proposed">;
    readonly reason: string;
    readonly application_refs: readonly ObjectRef[];
    readonly review_ref: ObjectRef;
};
export interface DomainDefinition {
    readonly title: string;
    readonly questions: string;
    readonly audience: string;
    readonly overview: string;
}
export type DomainChange = ({
    readonly kind: "create";
} & DomainDefinition) | ({
    readonly kind: "revise";
    readonly domain_ref: ObjectRef;
} & DomainDefinition) | {
    readonly kind: "move";
    readonly publication_ref: ObjectRef;
    readonly from_domain: ObjectId;
    readonly to_domain: ObjectId;
    readonly reason: string;
} | {
    readonly kind: "split";
    readonly domain_ref: ObjectRef;
    readonly new_domains: readonly (DomainDefinition & {
        readonly key: string;
    })[];
    readonly entry_assignments: readonly {
        readonly publication_ref: ObjectRef;
        readonly domain_key: string;
    }[];
    readonly reason: string;
} | {
    readonly kind: "retire";
    readonly domain_ref: ObjectRef;
    readonly successor_id: ObjectId;
    readonly reason: string;
};
export interface LearnPayloads {
    record_coaching: CoachingPayload;
    propose_reflection: ReflectionPayload;
    review_reflection: ReviewPayload;
    publish_reflection: PublishPayload;
    amend_publication: PublishPayload & {
        readonly target: ObjectRef;
        readonly reason: string;
        readonly mode: "correct" | "withdraw";
    };
    propose_lesson: LessonPayload;
    assess_lesson: {
        readonly invocation_id: ObjectId;
        readonly lesson_ref: ObjectRef;
        readonly assessment: Assessment;
    };
    organize_domain: {
        readonly invocation_id: ObjectId;
        readonly change: DomainChange;
    };
}
export type LearnCommand = CommandOf<LearnPayloads>;
export const LEARN_ACTIONS = ["record_coaching", "propose_reflection", "review_reflection", "publish_reflection", "amend_publication", "propose_lesson", "assess_lesson", "organize_domain"] as const;
export type DomainCommand = WorkCommand | LearnCommand;
export type CommandEnvelope<C = DomainCommand> = C & {
    readonly expected_revision: CommitId;
    readonly operation_id: string;
};
export type WriteEnvelope<C = DomainCommand> = CommandEnvelope<C>;
export interface TransactionRequest<C = DomainCommand> {
    readonly archiveId: ArchiveId;
    readonly expectedRevision: CommitId;
    readonly operationId: string;
    readonly command: C;
}
export interface ContentDescriptor {
    readonly digest: Digest;
    readonly bytes: number;
    readonly media_type: string;
}
export type ContentWrite = {
    readonly kind: "inline";
    readonly digest: Digest;
    readonly bytes: Uint8Array;
    readonly media_type: string;
} | {
    readonly kind: "sealed";
    readonly handle: string;
    readonly digest: Digest;
    readonly bytes: number;
    readonly media_type: string;
};
export interface CoverageBody {
    readonly invocation_id: ObjectId;
    readonly key: string;
    readonly title: string;
    readonly requirement: string;
    readonly required: boolean;
    readonly authority_refs: readonly AuthorityRef[];
    readonly retired: boolean;
}
export interface CriterionBody {
    readonly invocation_id: ObjectId;
    readonly key: string;
    readonly coverage_ids: readonly ObjectId[];
    readonly statement: string;
    readonly critical: boolean;
    readonly method: string;
    readonly retired: boolean;
}
export type Lifecycle = "active" | "blocked" | "completed" | "abandoned";
export interface InvocationBody {
    readonly title: string;
    readonly goal: string;
    readonly deliverable: string;
    readonly subject: string;
    readonly constraints: string;
    readonly exclusions: string;
    readonly frame_revision: number;
    readonly frame_history?: readonly {
        readonly frame_revision: number;
        readonly group: string;
        readonly rationale: string;
        readonly authority_ref?: AuthorityRef;
    }[];
    readonly lead: ActorIdentity;
    readonly lifecycle: Lifecycle;
    readonly coverage_ids: readonly ObjectId[];
    readonly criterion_ids: readonly ObjectId[];
    readonly candidate_ref?: ObjectRef;
    readonly next?: NextPayload;
    readonly lifecycle_history: readonly {
        readonly transition: string;
        readonly reason: string;
        readonly evidence_refs: readonly Ref[];
        readonly completion?: Completion;
    }[];
}
export interface AttemptBody extends PlanAttemptPayload {
    readonly progress: AttemptProgress;
    readonly progress_history?: readonly {
        readonly state: AttemptProgress;
        readonly reason: string;
    }[];
    readonly binding_history: readonly {
        readonly member_id: SessionId;
        readonly creation_ref: Ref;
        readonly exposure: string;
        readonly reason: string;
    }[];
    readonly replacement_attempt_id?: ObjectId;
}
export interface ArtifactBody {
    readonly invocation_id: ObjectId;
    readonly kind: ArtifactKind;
    readonly title: string;
    readonly content: ContentDescriptor;
    readonly refs: readonly Ref[];
    readonly domains: readonly ObjectId[];
    readonly status: "current" | "retired";
    readonly editors: readonly ActorIdentity[];
    readonly correction_of?: ObjectRef;
    readonly reason?: string;
}
export interface DecisionContext {
    readonly frame_revision: number;
    readonly candidate_ref?: ObjectRef;
}
export interface RecordBodies {
    invocation: InvocationBody;
    coverage: CoverageBody;
    criterion: CriterionBody;
    attempt: AttemptBody;
    artifact: ArtifactBody;
    contribution: ContributionPayload;
    finding: FindingPayload;
    decision: DecisionPayload & DecisionContext;
    candidate: WorkPayloads["set_candidate"] & {
        readonly frame_revision: number;
    };
    check: WorkPayloads["record_check"] & DecisionContext & {
        readonly provenance: "reported" | "observed";
    };
    challenge: ChallengePayload & {
        readonly resolution?: Omit<ResolveChallengePayload, "invocation_id" | "challenge_id">;
    };
    coaching: CoachingPayload;
    reflection: ReflectionPayload & {
        readonly status: "draft" | "published";
    };
    review: ReviewPayload;
    publication: PublishPayload & {
        readonly domain_id: ObjectId;
        readonly sequence: number;
        readonly status: "current" | "withdrawn";
        readonly supersedes?: ObjectRef;
        readonly reason?: string;
    };
    lesson: LessonPayload;
    application: {
        readonly invocation_id: ObjectId;
        readonly lesson_ref: ObjectRef;
        readonly assessment: Extract<Assessment, {
            kind: "application";
        }>;
    };
    assessment: {
        readonly invocation_id: ObjectId;
        readonly lesson_ref: ObjectRef;
        readonly assessment: Extract<Assessment, {
            kind: "decision";
        }>;
    };
    domain: DomainDefinition & {
        readonly invocation_id: ObjectId;
        readonly retired: boolean;
        readonly successor_id?: ObjectId;
        readonly primary_publication_ids?: readonly ObjectId[];
        readonly overview_author?: ActorIdentity;
        readonly change_kind?: "create" | "revise" | "move" | "split" | "retire";
        readonly change_reason?: string;
    };
}
export type ObjectKind = keyof RecordBodies;
export type RecordOf<K extends ObjectKind> = {
    readonly format: typeof ARCHIVE_FORMAT;
    readonly kind: K;
    readonly id: ObjectId;
    readonly object_revision: number;
    readonly created_sequence: number;
    readonly updated_sequence: number;
    readonly author: ActorIdentity;
    readonly body: RecordBodies[K];
};
export type DomainRecord = {
    [K in ObjectKind]: RecordOf<K>;
}[ObjectKind];
export const OBJECT_KINDS = ["invocation", "coverage", "criterion", "attempt", "artifact", "contribution", "finding", "decision", "candidate", "check", "challenge", "coaching", "reflection", "review", "publication", "lesson", "application", "assessment", "domain"] as const;
export interface Snapshot {
    readonly archiveId: ArchiveId;
    readonly projectId: ProjectId;
    readonly title: string;
    readonly revision: CommitId;
    readonly sequence: number;
    readonly formatVersion: typeof FORMAT_VERSION;
    readonly rendererVersion: string;
    readonly policy: PolicySnapshot;
    readonly bindings: readonly ProjectBinding[];
    readonly objects: readonly DomainRecord[];
    readonly objectHistory?: readonly DomainRecord[];
}
export type SemanticResult = {
    readonly id?: ObjectId;
    readonly object_revision?: number;
    readonly invocation_id?: ObjectId;
    readonly ids?: Readonly<Record<string, ObjectId>>;
    readonly status?: string;
    readonly message?: string;
};
export type ViewSelection = {
    readonly kind: "checkpoint";
    readonly invocation_id: ObjectId;
} | {
    readonly kind: "reading";
    readonly domain_id: ObjectId;
} | {
    readonly kind: "overview";
} | {
    readonly kind: "object";
    readonly object_id: ObjectId;
};
export interface MutationPlan {
    readonly upserts: readonly DomainRecord[];
    readonly content: readonly ContentWrite[];
    readonly views: readonly ViewSelection[];
    readonly result: SemanticResult;
    readonly policy?: PolicySnapshot;
}
export interface NativeMember {
    readonly sessionId: SessionId;
    readonly rootSessionId: SessionId;
    readonly name: string;
    readonly contextMode: "fresh" | "fork" | "continue";
    readonly creationRef: Ref;
}
export interface Approval {
    readonly id: string;
    readonly archiveId: ArchiveId;
    readonly invocationId?: ObjectId;
    readonly action: string;
    readonly active: boolean;
    readonly expires_at?: number;
}
export interface TrustedFacts {
    readonly actor: Actor;
    readonly now: number;
    readonly newId: (kind: ObjectKind) => ObjectId;
    readonly nativeMembers?: readonly NativeMember[];
    readonly approvals?: readonly Approval[];
    readonly contents?: readonly (ContentDescriptor & {
        readonly input: ArtifactContent;
        readonly write: ContentWrite;
    })[];
    readonly observedEventRefs?: readonly Ref[];
    readonly nativeTaskRefs?: readonly Extract<Ref, {
        kind: "native_task";
    }>[];
    readonly reviewerReassignments?: readonly ReviewerReassignment[];
}
export type FailureCode = "invalid_input" | "invalid_transition" | "not_authorized" | "not_found" | "binding_required" | "binding_ambiguous" | "revision_conflict" | "object_changed" | "operation_key_conflict" | "budget_exceeded" | "cursor_expired" | "storage_unavailable" | "lock_busy" | "outcome_unknown" | "unsupported_version" | "archive_corrupt" | "stale_inventory" | "destination_exists" | "restore_read_only" | "source_changed" | "remote_conflict" | "source_stop_required";
export interface Failure {
    readonly status: "refused";
    readonly code: FailureCode;
    readonly message: string;
    readonly retryable: boolean;
    readonly field?: string;
    readonly current_revision?: CommitId;
}
export type Result<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly error: Failure;
};
export function success<T>(value: T): Result<T> {
    return {
        ok: true, value
    };
}
export function failure(code: FailureCode, message: string, field?: string): Result<never> {
    return {
        ok: false, error: {
            status: "refused", code, message, retryable: code === "storage_unavailable" || code === "lock_busy", ...(field === undefined ? {} : {
                field
            })
        }
    };
}
export type Reducer<C = DomainCommand> = (snapshot: Snapshot, command: C, facts: TrustedFacts) => Result<MutationPlan>;
export interface Receipt {
    readonly status: "committed";
    readonly operation_id: string;
    readonly committed_revision: CommitId;
    readonly head_revision: CommitId;
    readonly sequence: number;
    readonly changed: readonly {
        readonly id: ObjectId;
        readonly object_revision: number;
    }[];
    readonly documents: readonly ViewSelection[];
    readonly result: SemanticResult;
}
export type Query = {
    readonly project_id?: ProjectId;
} & ({
    readonly kind: "context" | "projects";
} | {
    readonly kind: "invocation" | "checkpoint";
    readonly invocation_id: ObjectId;
    readonly revision?: CommitId;
} | {
    readonly kind: "object" | "artifact";
    readonly object_id: ObjectId;
    readonly object_revision?: number;
    readonly revision?: CommitId;
    readonly content_mode?: "summary" | "text" | "bytes";
    readonly cursor?: string;
} | {
    readonly kind: "list";
    readonly object_kind: ObjectKind;
    readonly invocation_id?: ObjectId;
    readonly domain_id?: ObjectId;
    readonly status?: string;
    readonly revision?: CommitId;
    readonly cursor?: string;
    readonly page_size?: number;
} | ({
    readonly kind: "history";
    readonly revision?: CommitId;
    readonly cursor?: string;
    readonly page_size?: number;
} & ({
    readonly object_id: ObjectId;
} | {
    readonly invocation_id: ObjectId;
})) | {
    readonly kind: "reading";
    readonly domain_id: ObjectId;
    readonly revision?: CommitId;
    readonly include_drafts?: boolean;
    readonly cursor?: string;
    readonly page_size?: number;
} | {
    readonly kind: "lessons";
    readonly task_context: Applicability;
    readonly domain_id?: ObjectId;
    readonly status?: LessonStatus;
    readonly revision?: CommitId;
    readonly text?: string;
    readonly cursor?: string;
    readonly page_size?: number;
} | {
    readonly kind: "receipt";
    readonly operation_id: string;
} | {
    readonly kind: "environment_preferences";
    readonly role: string;
    readonly task_context: Applicability;
});
/**
 * The three facts that let a browser join "this Session's Workspace" to "this archive project".
 *
 * A `ProjectBinding` is a whole mapping — world identity, canonical address, native workspace
 * and session ref, baseline. None of that belongs on a browser row: it is a Host fact, and a
 * reader needs exactly one question answered, "may I attribute this project to this
 * workspace?". So the row carries the claim, not the mapping.
 *
 * `active` is the literal `true` on purpose. A descriptor only ever describes an **active**
 * binding: the store projects one when exactly one binding is active, and says `binding: null`
 * otherwise (zero active bindings, or several). Encoding "not active" as `false` here would
 * invent a fourth state the joining reader cannot act on, and would tempt a caller to
 * attribute a project by a binding that no longer maps anything.
 *
 * Wire casing follows the other project-row fields (`project_id`, `read_revision`,
 * `binding_id`), because `ProjectSummary` *is* the wire row rather than a domain record.
 */
export interface ProjectBindingDescriptor {
    readonly native_workspace_ref: string;
    readonly canonical_address: string;
    readonly active: true;
}
/**
 * Why a project row has no single active binding, when it says so explicitly.
 *
 * `"active"` accompanies a descriptor; `"none"` and `"multiple"` accompany `binding: null`.
 * The distinction is the whole reason this field exists: zero active bindings is a project
 * nobody may address by workspace, while several is the state `Store.resolve`/`readTarget`
 * refuse as `binding_ambiguous`. A reader that could only see "no descriptor" would fold the
 * second into the first and confidently show a different project.
 */
export type ProjectBindingState = "active" | "none" | "multiple";
export interface ProjectSummary {
    readonly project_id: ProjectId;
    readonly title: string;
    readonly read_revision: CommitId;
    readonly authorization_epoch: number;
    readonly capabilities: readonly string[];
    readonly binding_id?: string;
    /**
     * This project's attribution to one native Workspace — three states, not two.
     *
     * 1. **A descriptor** — exactly one active binding names this Workspace; join on it.
     * 2. **`null`** — the Host says this project has *no single* active binding (none, or
     *    several: see `binding_state`). This is a **statement**, and it is the statement a
     *    Client must render as "no project of this session's" rather than as a refusal to
     *    answer. Without it, a genuinely unbound project was indistinguishable from an older
     *    Host and the tab showed "this Host cannot say" over an owner's bootstrap path.
     * 3. **Absent** — this Host predates the field: **ignorance**, not a statement. A Client
     *    must treat absence as "this Host cannot say which workspace this project is bound to",
     *    which is a different state from "says there is none", and never a reason to guess
     *    from a path or a title.
     *
     * Additive and absent-tolerant in both directions: older Hosts omit it and every read
     * decodes; older Clients ignore it.
     */
    readonly binding?: ProjectBindingDescriptor | null;
    /**
     * Which of the three `binding` states this row is in, so `binding: null` is not ambiguous
     * between "none" and "several".
     *
     * The place it changes an answer: several active bindings on *another* project, one of
     * them naming this session's Workspace, would otherwise be invisible — the row would read
     * as "no single binding elsewhere" and the tab would confidently show a second project
     * that the Host itself refuses with `binding_ambiguous`. With this field the Client can
     * see that such a candidate exists and declines to attribute a different project
     * confidently.
     *
     * Same rules as `binding`: absent on an older Host, present ⇒ one of the three literals.
     */
    readonly binding_state?: ProjectBindingState;
}
export interface ReadPage<T = QueryItem> {
    readonly project_id: ProjectId;
    readonly read_revision: CommitId;
    readonly authorization_epoch: number;
    readonly items: readonly T[];
    readonly completeness: "complete" | "partial";
    readonly partial_reason?: string;
    readonly next_cursor?: string;
}
export type UploadCommand = {
    readonly action: "begin";
    readonly payload: {
        readonly media_type: string;
        readonly total_bytes: number;
        readonly digest: Digest;
        readonly invocation_id: ObjectId;
    };
} | {
    readonly action: "chunk";
    readonly payload: {
        readonly upload_id: string;
        readonly offset: number;
        readonly bytes: string;
        readonly digest: Digest;
    };
} | {
    readonly action: "status" | "commit" | "seal" | "cancel";
    readonly payload: {
        readonly upload_id: string;
    };
};
export interface ArchiveLimits {
    readonly inline_input_bytes: number;
    readonly response_bytes: number;
    readonly artifact_bytes: number;
    readonly upload_chunk_bytes: number;
    readonly upload_total_bytes: number;
    readonly concurrent_uploads: number;
    readonly page_items: number;
}
export interface AdminPayloads {
    initialize: {
        readonly root_handle: string;
        readonly source_descriptor: SourceDescriptor;
        readonly initial_grants: readonly GrantRequest[];
        readonly limits: ArchiveLimits;
    };
    bind: {
        readonly source_descriptor: SourceDescriptor;
        readonly mapping_evidence: readonly Ref[];
        readonly reason: string;
    };
    rebind: AdminPayloads["bind"];
    grant: GrantRequest & {
        readonly reason: string;
    };
    revoke: {
        readonly grant_id: string;
        readonly reason: string;
    };
    takeover: {
        readonly invocation_id: ObjectId;
        readonly new_lead_session_id: SessionId;
        readonly reason: string;
    };
    assign_reviewer: {
        readonly proposal_ref: ObjectRef;
        readonly reviewer_session_id: SessionId;
        readonly delegated_rights: readonly Right[];
    };
    pause: {
        readonly reason: string;
    };
    resume: {
        readonly reason: string;
        readonly diagnostic_ref: Ref;
    };
    inventory_import: {
        readonly source_handle: string;
        readonly selection: readonly string[];
        readonly budget: number;
    };
    commit_import: {
        readonly inventory_id: string;
        readonly accepted_exceptions: readonly string[];
        readonly approval_ref: AuthorityRef;
    };
    export: {
        readonly revision: CommitId;
        readonly selection: readonly ObjectId[];
        readonly destination_handle: string;
        readonly overwrite_approval?: AuthorityRef;
    };
    backup: {
        readonly revision: CommitId;
        readonly destination_handle: string;
    };
    restore: {
        readonly backup_handle: string;
        readonly mapping_evidence: readonly Ref[];
    };
    activate_restore: {
        readonly candidate_id: string;
        readonly mode: "lossless" | "lossy";
        readonly source_descriptor: SourceDescriptor;
        readonly initial_grants: readonly GrantRequest[];
        readonly approval_ref: AuthorityRef;
        readonly source_stop_evidence: readonly Ref[];
        readonly final_head_ref?: AuthorityRef;
        readonly loss_statement?: string;
    };
    relocate: {
        readonly destination_handle: string;
        readonly source_stop_evidence: readonly Ref[];
        readonly mapping_evidence: readonly Ref[];
        readonly source_descriptor: SourceDescriptor;
        readonly initial_grants: readonly GrantRequest[];
        readonly approval_ref: AuthorityRef;
    };
    plan_maintenance: {
        readonly kind: "gc" | "purge";
        readonly backup_handle: string;
        readonly content_digests?: readonly Digest[];
        readonly reason: string;
    } | {
        readonly kind: "legacy_upgrade";
        readonly source_handle: string;
        readonly target_format: string;
        readonly reason: string;
    };
    upgrade: {
        readonly target_format: string;
        readonly migration_plan_ref: Ref;
        readonly approval_ref: AuthorityRef;
        readonly source_stop_ref: AuthorityRef;
        readonly source_stop_evidence: readonly Ref[];
    };
    diagnose: {
        readonly scope: string;
    };
    maintain: {
        readonly plan_ref: Ref;
        readonly approval_ref: AuthorityRef;
    };
    configure_replica: {
        readonly destination_handle: string;
        readonly credential_handle: string;
        readonly expected_remote_identity: string;
    };
    push_replica: {
        readonly replica_id: string;
        readonly local_revision: CommitId;
    };
    fetch_replica: {
        readonly replica_id: string;
        readonly expected_remote_revision: CommitId;
    };
}
export type AdminCommand = CommandOf<AdminPayloads>;
export type SourceDescriptor = Omit<ProjectBinding, "bindingId" | "active">;
export type AdminEnvelope = (Extract<AdminCommand, {
    action: "initialize";
}> & {
    readonly expected_revision: "absent";
    readonly operation_id: string;
}) | (Exclude<AdminCommand, {
    action: "initialize";
}> & {
    readonly project_id: ProjectId;
    readonly expected_revision: CommitId;
    readonly operation_id: string;
});
export interface OwnerContext {
    readonly capabilities: readonly string[];
    readonly root_handles: readonly string[];
    readonly source_handles: readonly string[];
    readonly destination_handles: readonly string[];
    /**
     * Live `kind: "backup"` capabilities the owner may pass as `backup_handle`.
     *
     * `restore` and `plan_maintenance` both take a `backup_handle`, and both resolve it with
     * `handles.use(actor, handle, "backup")` (`history.ts:127`), so a handle produced by a
     * backup-purpose `choose` was unusable: no projection carried that kind, and the UI could
     * only offer `destination` handles, which those calls refuse. This is the ordinary
     * recovery path, not an optional extra.
     *
     * Deliberately its own field rather than a widened `destination_handles`: the kinds mean
     * different things (`backup.destination_handle` resolves as `destination`), and merging
     * them would let a form offer a handle the backend then rejects.
     *
     * Opaque ids only. No path, URL or credential: a backup location is a Host fact, and a
     * caller needs nothing but the handle string. Every use still re-checks actor, kind and
     * expiry inside `handles.use()`, so listing widens no authority.
     */
    readonly backup_handles?: readonly string[];
    /** Why `backup_handles` is empty, when it is. Advisory text, not a code path. */
    readonly backup_handles_reason?: string;
    readonly projects: readonly ProjectSummary[];
    /**
     * The authenticated owner this response was produced for.
     *
     * `initialize` requires at least one initial grant, and a grant's `subject` is
     * an `ActorIdentity`. Before this field existed a Client could only obtain a
     * legal subject by being told the ids out of band — which meant either asking a
     * user to type internal identifiers or having a probe read them from a fixture.
     * Both are guesses dressed as authority, so the owner is stated here instead.
     *
     * The value is derived from the **verified invocation** (the same principal the
     * owner guard already admitted), narrowed to its owner variant and projected by
     * {@link actorIdentity}; it is never read from a request body, so a caller cannot
     * assert a subject and have it echoed.
     *
     * The type is the **owner variant only** rather than the whole `ActorIdentity`
     * union: this context is reachable only through an owner-guarded endpoint, so a
     * `session` subject here would mean the guard failed. Declaring the narrow type
     * makes that unrepresentable instead of leaving a reader to infer it.
     *
     * It carries two opaque host-scoped ids and no credential, cookie or signature.
     */
    readonly current_owner: Extract<ActorIdentity, { kind: "owner" }>;
    /**
     * The deployment fact a first-run owner cannot otherwise learn: the *name* of
     * the execution world the project's source lives in.
     *
     * `initialize` and `bind` both carry a `source_descriptor.worldIdentity`, and
     * the Host refuses a descriptor that names a different world than the one this
     * deployment declared. Without this projection the only ways to obtain the
     * value were to read it out of band (a fixture, a handoff file) or to have the
     * operator type it — both are guesses presented as configuration, and both
     * made a pure-UI first run impossible.
     *
     * **Optional on the wire, always present from this product's Host.** An absent
     * field means the Host does not project it; a Client must then say that it
     * cannot initialize rather than filling in a default. That is a compatibility
     * rule, not a fallback: there is no world name this package could invent.
     *
     * The value is a deployment **label** (the same string the Host compares a
     * descriptor against), not a path, URL, credential or session identity, and it
     * is read from the deployment's own configuration at composition time — never
     * from a request body, a Host path, a Session cwd or another actor's identity.
     * Only an authenticated owner reaches this projection at all.
     */
    readonly deployment?: DeploymentContext;
    /**
     * Native Sessions this owner may name as a **grant subject**, for the
     * grant-taking forms.
     *
     * Why this exists: `GrantRequest.subject` is an `ActorIdentity`, and for a
     * session that means two opaque host-scoped ids (`sessionId` and
     * `rootSessionId`). Before this projection the only ways to obtain them were to
     * read a fixture or have the operator paste raw JSON — a guess dressed as
     * authority, and the specific reason a user could not tell whom they were
     * granting to.
     *
     * Optional on the wire: a Host that predates it omits the field, and a Client
     * must then say that no candidate can be offered rather than inventing one.
     *
     * **Not an authorization.** Every entry is only a *name* the owner may submit;
     * `grant` still runs the existing policy check (`sameActor`, scope and right
     * validation) against the submitted subject. Listing a session here grants it
     * nothing, and a session that is not listed is still refused by the backend for
     * the ordinary reasons.
     *
     * Only an authenticated owner reaches this projection, and — deliberately — it
     * is **not** the global agent registry: see `grantSubjectView` for the
     * workspace-scoped rule that decides what may appear.
     */
    readonly grant_subjects?: readonly GrantSubjectCandidate[];
    /** Why `grant_subjects` is empty, when it is. Advisory text, not a code path. */
    readonly grant_subjects_reason?: string;
    /**
     * Network replica capabilities the owner may bind with `configure_replica`.
     *
     * Why this is separate from `destination_handles`: that field lists filesystem
     * destinations (`kind: "destination"`), and widening it to carry network replicas would
     * change what every existing consumer means by it. A replica selection has no path at
     * all — its endpoint belongs to the deployment — so the two are not interchangeable and
     * get separate projections.
     *
     * Each entry is an **already-authorized** capability (`choose` produced it), not a
     * deployment catalogue. `deployment_key` and `identity` are the authorizer's own facts
     * and never the caller's: the key is written into the capability at `choose` time and
     * disappears with it, so a picker cannot re-point an existing handle at another
     * destination.
     *
     * Optional on the wire: a Host that predates it omits the field, and the Client must say
     * so rather than pretend no replica exists.
     */
    readonly replica_handles?: readonly ReplicaCapability[];
    /** Why `replica_handles` is empty, when it is. Advisory text, not a code path. */
    readonly replica_handles_reason?: string;
    /**
     * Replicas this project has **already configured**, so `push_replica`/`fetch_replica`
     * can be driven from a name instead of a UUID the user has to copy out of a response.
     *
     * Strictly separate from `replica_handles`: that field lists capabilities the owner may
     * still `choose` (a replica that does not exist yet), while this one lists records that
     * already exist. Mixing them would let a form offer "configure" where it means "push".
     *
     * Each entry is a **whitelisted projection** of the stored record, never the record
     * itself: the stored shape also carries a destination capability handle and a credential
     * handle, and neither belongs in a browser.
     */
    readonly replicas?: readonly ConfiguredReplica[];
    /** Why `replicas` is empty, when it is. Advisory text, not a code path. */
    readonly replicas_reason?: string;
}
/**
 * One already-configured replica, as far as a picker needs to know it.
 *
 * `id`, `state` and the revisions come straight from the stored record and are always
 * present. `label`, `target` and `identity` are **optional on purpose**: the record keeps
 * only a destination *capability handle*, and a handle expires (default fifteen minutes), so
 * after that the label can no longer be resolved. An absent label is a normal state — the UI
 * falls back to `id` — not a decode failure, and it must never be filled in by guessing.
 */
export interface ConfiguredReplica {
    /**
     * The project this replica belongs to, taken from the loop that read it.
     *
     * Required, not optional: the list aggregates every project this owner can read, so a row
     * without its project would leave the UI unable to tell whether the id belongs to the
     * project whose form is open. That is a wrong-target risk — the form would offer another
     * project's replica, and the submission would fail or point somewhere unexpected. The UI
     * filters by its own `selected.project_id`; this value is never inferred from that
     * selection, it is the project the record was actually read under.
     */
    readonly project_id: string;
    /** Pass as `push_replica.replica_id` / `fetch_replica.replica_id`. Stable across reloads. */
    readonly id: string;
    /** The Host's own state for this replica. Not invented here. */
    readonly state: "configured" | "pushed" | "unknown";
    /** Known remote revision, when the Host recorded one. */
    readonly expected_revision?: string;
    /** Last local revision known to the Host, when recorded. */
    readonly last_local_revision?: string;
    /** Readable name for the picker; absent once the destination capability has expired. */
    readonly label?: string;
    /** Which replica shape this record is, when it can still be resolved. */
    readonly target?: "network" | "file";
    /** Expected remote identity (network) or Host world (file), when resolvable. */
    readonly identity?: string;
}
/**
 * One replica capability the owner may bind with `configure_replica`.
 *
 * A replica has **two real shapes**, and the difference is a deployment fact rather than a
 * caller choice: the replication engine treats a capability carrying a `deploymentKey` as the
 * network shape and everything else as a Host-local **file** shape (`replication.ts:208-210`,
 * `:286-288`). A single flat record with a required `deployment_key` therefore cannot express
 * a legitimate file replica — it would either drop it or, worse, let a file capability be
 * read as a network one. So this is a discriminated union and `deployment_key` exists only in
 * the network arm.
 *
 * Neither arm carries a URL or a credential: the endpoint is a deployment fact, and the
 * credential is a separate `configure_replica` argument (`file` replicas require the literal
 * `"none"`). A `file` arm also does not carry the absolute path: the display `label` is enough
 * for a picker, and a Host path is not something a projection needs to publish.
 */
export type ReplicaCapability = ReplicaNetworkCapability | ReplicaFileCapability;
interface ReplicaCapabilityBase {
    /** Pass as `configure_replica.destination_handle`. */
    readonly handle: string;
    readonly kind: "replica";
    /** The trusted execution world the capability was authorized in. */
    readonly world: string;
    /** Capability expiry (epoch ms), when the Host reports one. */
    readonly expires_at?: number;
    /** Human-readable name for a picker. Never a credential or an endpoint. */
    readonly label: string;
}
/**
 * A network replica: the deployment declares where it lives.
 *
 * `identity` is the deployment-declared remote identity, and the capability's
 * `deployment_key` is what the authorizer granted at `choose` time, so a picker cannot
 * re-point an existing handle at another destination.
 */
export interface ReplicaNetworkCapability extends ReplicaCapabilityBase {
    readonly target: "network";
    /** The deployment's own destination name; also the replication `deploymentKey`. */
    readonly deployment_key: string;
    /** For `expected_remote_identity`. */
    readonly identity: string;
}
/**
 * A Host-local file replica.
 *
 * It has no `deployment_key` at all — that absence is what makes it the file shape — and the
 * engine additionally requires its world to be the registered Host world and its
 * `credential_handle` to be exactly `"none"` (`replication.ts:178-187`).
 */
export interface ReplicaFileCapability extends ReplicaCapabilityBase {
    readonly target: "file";
    /**
     * For `expected_remote_identity`. The engine requires this to equal the capability's own
     * world for a file replica, so it is projected from that world rather than invented.
     */
    readonly identity: string;
}
/**
 * One Session the owner may choose as a grant subject.
 *
 * The two ids are the whole identity of a session subject and they are **not
 * interchangeable**: `rootSessionId` is the owning tree's root, and copying
 * `sessionId` into it (which the fixtures make look correct, since there the caller
 * *is* its own root) would produce a subject that `sameActor` never matches — a
 * grant that silently authorizes nobody.
 */
/**
 * The identity one existing grant was issued to, as a diagnosis row states it.
 *
 * This is `ActorIdentity` — the same two shapes a `Grant.subject` already has — and
 * deliberately nothing more: no display name, no email, no host path. A revoke picker needs
 * to tell "the owner's own grant" from "a session's grant", and the ids are what the backend
 * matches; a name would have to be guessed or pulled from another projection, and a guessed
 * name is how a user revokes the wrong grant.
 */
export type GrantSubjectIdentity = ActorIdentity;
export interface GrantSubjectCandidate {
    readonly kind: "session";
    readonly sessionId: string;
    /** The tree root this session really belongs to. Never copied from `sessionId`. */
    readonly rootSessionId: string;
    /** Native display name (`path`/`name`/`label`), when the Host holds one. */
    readonly name?: string;
    /** The native activity flag, when known. Absent is not "inactive". */
    readonly activity?: "running" | "inactive";
    /** Distance below the root; 0 for the root itself. */
    readonly depth?: number;
}
/** Deployment facts an authenticated owner may read. Closed: at most two fields. */
export interface DeploymentContext {
    /** The deployment-declared source execution world. Non-empty; opaque label. */
    readonly sourceWorld: string;
    /**
     * The deployment's **Host-local** execution world: the one in which archive-side
     * locations (root, destination, backup) actually live.
     *
     * `sourceWorld` is the wrong answer for those kinds and must never be substituted
     * for them: a source often runs in a different world from the Host, and the
     * authorizer compares the two labels separately (`kind === "source" ? source :
     * hostLocal`). Before this field existed a user could only fill an archive
     * location by copying the source label — which happens to work exactly when a
     * fixture declares both labels equal, and fails on a real two-world deployment.
     *
     * Optional on the wire so a Host that predates it still decodes: a Client then
     * reports archive locations as unavailable rather than guessing.
     *
     * A label, never a path, URL or credential; read from the deployment's own
     * composition (`options.hostWorld`), not derived from `sourceWorld`, a request,
     * or any filesystem address.
     */
    readonly archiveWorld?: string;
}
/**
 * Turn already-resolved native session rows into the closed candidate list.
 *
 * Pure on purpose: the *selection* rules that matter for safety are all here, so
 * they are testable without a Host, and the Host-side gatherer only resolves native
 * objects. The rules:
 *
 * - A candidate needs **both** ids as non-empty strings. A row whose root is missing
 *   is dropped rather than defaulted to its own id: defaulting is precisely the bug
 *   that makes a grant match nobody, because `sameActor` compares the pair.
 * - `rootSessionId` is whatever the caller resolved from the native tree. This
 *   function never derives one, so it cannot "repair" a wrong mapping.
 * - Duplicates by `sessionId` collapse to the first occurrence; a session cannot be
 *   two subjects.
 * - Order is stable and total: root before children, then by name, then by id. A
 *   caller re-rendering the same native state gets the same order, and two sessions
 *   sharing a display name still have distinct positions (by id) instead of
 *   swapping places.
 * - The list is capped, and the cap is applied after sorting so the cut is
 *   deterministic rather than dependent on registry iteration order.
 * @param rows - resolved session facts, already filtered to what this owner may see.
 * @returns the closed candidate list.
 */
export function grantSubjectView(rows: readonly {
    readonly sessionId: string;
    readonly rootSessionId: string;
    readonly name?: string;
    readonly activity?: "running" | "inactive";
    readonly depth?: number;
}[], max = 256): readonly GrantSubjectCandidate[] {
    const seen = new Set<string>();
    const kept: GrantSubjectCandidate[] = [];
    for (const row of rows) {
        if (typeof row.sessionId !== "string" || row.sessionId.trim() === "") continue;
        if (typeof row.rootSessionId !== "string" || row.rootSessionId.trim() === "") continue;
        if (seen.has(row.sessionId)) continue;
        seen.add(row.sessionId);
        kept.push({
            kind: "session",
            sessionId: row.sessionId,
            rootSessionId: row.rootSessionId,
            ...(typeof row.name === "string" && row.name.trim() !== "" ? { name: row.name } : {}),
            ...(row.activity === "running" || row.activity === "inactive" ? { activity: row.activity } : {}),
            ...(typeof row.depth === "number" && Number.isSafeInteger(row.depth) && row.depth >= 0 ? { depth: row.depth } : {}),
        });
    }
    kept.sort((left, right) => (left.depth ?? 0) - (right.depth ?? 0)
        || (left.name ?? "").localeCompare(right.name ?? "", "en")
        || left.sessionId.localeCompare(right.sessionId, "en"));
    return kept.slice(0, max);
}
/**
 * Build the owner catalogue response from named fields, with the deployment facts
 * supplied separately by the Host that composed this product.
 *
 * The rules this function exists to hold, each of which an inline object literal in
 * the Host got wrong or could get wrong on the next edit:
 *
 * 1. Deployment facts are never copied from the inner `base` value. The registry's
 *    context is storage-derived; a stored or echoed `deployment` there must not
 *    become the answer, so both fields are taken from the second argument only.
 * 2. The two worlds stay distinct. `sourceWorld` and `archiveWorld` are separate
 *    declarations and are projected as such; there is deliberately no code path that
 *    fills one from the other, because the authorizer compares them separately and a
 *    substitution would show a user a world the Host will refuse.
 * 3. The response is a closed list of fields. Anything else a future store puts on
 *    `base` is not projected to a browser by accident.
 * @param base - the authorized context: capabilities, handles, projects and the verified owner.
 * @param deployment - the deployment declarations from this Host's own composition.
 * @returns the wire response.
 */
export function ownerContextView(base: OwnerContext, deployment: DeploymentContext): OwnerContext {
    return {
        capabilities: [...base.capabilities],
        root_handles: [...base.root_handles],
        source_handles: [...base.source_handles],
        destination_handles: [...base.destination_handles],
        ...(base.backup_handles === undefined ? {} : { backup_handles: [...base.backup_handles] }),
        ...(base.backup_handles_reason === undefined ? {} : { backup_handles_reason: base.backup_handles_reason }),
        projects: base.projects,
        current_owner: base.current_owner,
        deployment: {
            sourceWorld: deployment.sourceWorld,
            ...(deployment.archiveWorld === undefined ? {} : { archiveWorld: deployment.archiveWorld }),
        },
    };
}
export interface ArchiveInterface {
    execute(actor: Actor, request: TransactionRequest, signal: AbortSignal): Promise<Result<Receipt>>;
    query(actor: Actor, target: BoundTarget, query: Query, signal: AbortSignal): Promise<Result<ReadPage>>;
}
export interface RenderedView {
    readonly selection: ViewSelection;
    readonly media_type: "text/markdown";
    readonly text: string;
    readonly renderer_version: string;
}
export interface Projection {
    render(snapshot: Snapshot, selections: readonly ViewSelection[]): readonly RenderedView[];
}
/** Already-authorized IO facts supplied to the pure query module. */
export interface HistoryEntry {
    readonly committed_revision: CommitId;
    readonly operation_id: string;
    readonly sequence: number;
    readonly action: string;
    readonly actor: ActorIdentity;
    readonly changed: readonly ObjectRef[];
}
export interface ArtifactPage extends ContentDescriptor {
    readonly object_ref: ObjectRef;
    readonly offset: number;
    readonly next_offset?: number;
    readonly text?: string;
    readonly base64?: string;
}
export interface EnvironmentPreferences {
    readonly role: string;
    readonly desired_revision: string;
    readonly applied_status: "pending" | "applied" | "failed" | "unknown";
    readonly candidates: readonly {
        readonly selection: RequestedSelection;
        readonly reason: string;
        readonly availability: "available" | "unavailable" | "unknown";
    }[];
}
export interface LessonMatch {
    readonly lesson: RecordOf<"lesson">;
    readonly status: LessonStatus;
    readonly applicability: "matched" | "unknown" | "mismatch";
    readonly reasons: readonly string[];
    readonly snippet?: string;
}
export type QueryItem = DomainRecord | ProjectSummary | Receipt | HistoryEntry | ArtifactPage | EnvironmentPreferences | RenderedView | LessonMatch | StructuredContentPage;
export interface QueryFacts {
    readonly actor: Actor;
    readonly now: number;
    readonly responseBytes?: number;
    readonly pageItems?: number;
    readonly searchScanObjects?: number;
    readonly offset?: number;
    readonly nextCursor?: (nextOffset: number) => string;
    readonly receipt?: Receipt;
    readonly history?: readonly HistoryEntry[];
    readonly content?: ArtifactPage;
    readonly environment?: EnvironmentPreferences;
    readonly projects?: readonly ProjectSummary[];
    readonly resolveObject?: (ref: ObjectRef) => DomainRecord | undefined;
}
/** Complete generated representation, distinct from an artifact's original bytes. */
export interface StructuredContentPage {
    readonly kind: "object_content";
    readonly generated: true;
    readonly object_ref: ObjectRef;
    readonly media_type: "application/json" | "text/markdown";
    readonly total_bytes: number;
    readonly offset: number;
    readonly next_offset?: number;
    readonly text?: string;
    readonly base64?: string;
}
