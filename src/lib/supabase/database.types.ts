type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Company = {
  id: string;
  name: string;
  country: string;
  business_details: string;
  time_zone: string;
  created_at: string;
};

type CompanyTrial = {
  company_id: string;
  started_at: string;
  ends_at: string;
};

type CompanyBilling = {
  company_id: string;
  plan: string;
  status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  past_due_since: string | null;
  grace_until: string | null;
  suspended_at: string | null;
  delete_after: string | null;
  checkout_plan: string | null;
  checkout_expires_at: string | null;
  checkout_idempotency_key: string | null;
  checkout_trial_end: string | null;
  last_stripe_event_created: number | null;
  updated_at: string;
};

type Profile = {
  user_id: string;
  name: string;
};

type CompanyMembership = {
  company_id: string;
  user_id: string;
  role: string;
  created_at: string;
};

type CompanyInvitation = {
  id: string;
  company_id: string;
  email: string;
  role: string;
  token_hash: string;
  invited_by: string;
  accepted_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

type OwnerEnrollment = {
  user_id: string;
  company_id: string;
};

type Supplier = {
  id: string;
  company_id: string;
  name: string;
  contact_email: string | null;
  archived_at: string | null;
  created_at: string;
};

type DocumentRequirement = {
  id: string;
  company_id: string;
  name: string;
  renewal_months: number;
  created_at: string;
};

type DocumentRequest = {
  id: string;
  company_id: string;
  supplier_id: string;
  deadline: string | null;
  created_at: string;
};

type DocumentRequestItem = {
  id: string;
  company_id: string;
  request_id: string;
  requirement_id: string;
  status: string;
  expires_on: string | null;
  created_at: string;
};

type DocumentVersion = {
  id: string;
  company_id: string;
  item_id: string;
  version_number: number;
  storage_path: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  expires_on: string | null;
  submitted_by: string | null;
  created_at: string;
};

type DocumentReviewEvent = {
  id: string;
  company_id: string;
  item_id: string;
  version_id: string;
  status: string;
  actor_id: string | null;
  reason: string | null;
  expires_on: string | null;
  created_at: string;
};

type SupplierUploadLink = {
  id: string;
  company_id: string;
  request_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_by: string;
  created_at: string;
};

type SupplierPortalRateLimit = {
  key_hash: string;
  kind: string;
  request_count: number;
  window_started_at: string;
};

type Notification = {
  id: string;
  company_id: string;
  item_id: string;
  version_id: string;
  kind: string;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      notifications: {
        Row: Notification;
        ComputedFields: never;
        Insert: Pick<Notification, "company_id" | "item_id" | "version_id" | "kind"> & Partial<Pick<Notification, "id" | "created_at">>;
        Update: Partial<Notification>;
        Relationships: [{
          foreignKeyName: "notifications_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "notifications_company_id_item_id_version_id_fkey";
          columns: ["company_id", "item_id", "version_id"];
          isOneToOne: false;
          referencedRelation: "document_versions";
          referencedColumns: ["company_id", "item_id", "id"];
        }];
      };
      supplier_portal_rate_limits: {
        Row: SupplierPortalRateLimit;
        ComputedFields: never;
        Insert: SupplierPortalRateLimit;
        Update: Partial<SupplierPortalRateLimit>;
        Relationships: [];
      };
      company_trials: {
        Row: CompanyTrial;
        ComputedFields: never;
        Insert: Pick<CompanyTrial, "company_id"> & Partial<Pick<CompanyTrial, "started_at" | "ends_at">>;
        Update: Partial<CompanyTrial>;
        Relationships: [{
          foreignKeyName: "company_trials_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: true;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      company_billing: {
        Row: CompanyBilling;
        ComputedFields: never;
        Insert: Pick<CompanyBilling, "company_id" | "plan" | "status"> &
          Partial<Omit<CompanyBilling, "company_id" | "plan" | "status">>;
        Update: Partial<CompanyBilling>;
        Relationships: [{
          foreignKeyName: "company_billing_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: true;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      companies: {
        Row: Company;
        ComputedFields: never;
        Insert: Omit<Company, "id" | "created_at" | "time_zone"> & Partial<Pick<Company, "id" | "created_at" | "time_zone">>;
        Update: Partial<Company>;
        Relationships: [];
      };
      profiles: {
        Row: Profile;
        ComputedFields: never;
        Insert: Profile;
        Update: Partial<Profile>;
        Relationships: [];
      };
      company_memberships: {
        Row: CompanyMembership;
        ComputedFields: never;
        Insert: Omit<CompanyMembership, "created_at"> & Partial<Pick<CompanyMembership, "created_at">>;
        Update: Partial<CompanyMembership>;
        Relationships: [{
          foreignKeyName: "company_memberships_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      company_invitations: {
        Row: CompanyInvitation;
        ComputedFields: never;
        Insert: Omit<CompanyInvitation, "id" | "created_at" | "expires_at" | "accepted_at" | "revoked_at"> &
          Partial<Pick<CompanyInvitation, "id" | "created_at" | "expires_at" | "accepted_at" | "revoked_at">>;
        Update: Partial<CompanyInvitation>;
        Relationships: [{
          foreignKeyName: "company_invitations_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      owner_enrollments: {
        Row: OwnerEnrollment;
        ComputedFields: never;
        Insert: OwnerEnrollment;
        Update: Partial<OwnerEnrollment>;
        Relationships: [{
          foreignKeyName: "owner_enrollments_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: true;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      suppliers: {
        Row: Supplier;
        ComputedFields: never;
        Insert: Pick<Supplier, "company_id" | "name"> & Partial<Omit<Supplier, "company_id" | "name">>;
        Update: Partial<Supplier>;
        Relationships: [{
          foreignKeyName: "suppliers_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      document_requirements: {
        Row: DocumentRequirement;
        ComputedFields: never;
        Insert: Pick<DocumentRequirement, "company_id" | "name" | "renewal_months"> & Partial<Pick<DocumentRequirement, "id" | "created_at">>;
        Update: Partial<DocumentRequirement>;
        Relationships: [{
          foreignKeyName: "document_requirements_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }];
      };
      document_requests: {
        Row: DocumentRequest;
        ComputedFields: never;
        Insert: Pick<DocumentRequest, "company_id" | "supplier_id"> & Partial<Pick<DocumentRequest, "id" | "created_at" | "deadline">>;
        Update: Partial<DocumentRequest>;
        Relationships: [{
          foreignKeyName: "document_requests_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "document_requests_company_id_supplier_id_fkey";
          columns: ["company_id", "supplier_id"];
          isOneToOne: false;
          referencedRelation: "suppliers";
          referencedColumns: ["company_id", "id"];
        }];
      };
      document_request_items: {
        Row: DocumentRequestItem;
        ComputedFields: never;
        Insert: Pick<DocumentRequestItem, "company_id" | "request_id" | "requirement_id"> & Partial<Pick<DocumentRequestItem, "id" | "created_at" | "status" | "expires_on">>;
        Update: Partial<DocumentRequestItem>;
        Relationships: [{
          foreignKeyName: "document_request_items_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "document_request_items_company_id_request_id_fkey";
          columns: ["company_id", "request_id"];
          isOneToOne: false;
          referencedRelation: "document_requests";
          referencedColumns: ["company_id", "id"];
        }, {
          foreignKeyName: "document_request_items_company_id_requirement_id_fkey";
          columns: ["company_id", "requirement_id"];
          isOneToOne: false;
          referencedRelation: "document_requirements";
          referencedColumns: ["company_id", "id"];
        }];
      };
      document_versions: {
        Row: DocumentVersion;
        ComputedFields: never;
        Insert: Omit<DocumentVersion, "created_at" | "expires_on" | "submitted_by"> & Partial<Pick<DocumentVersion, "created_at" | "expires_on" | "submitted_by">>;
        Update: Partial<DocumentVersion>;
        Relationships: [{
          foreignKeyName: "document_versions_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "document_versions_company_id_item_id_fkey";
          columns: ["company_id", "item_id"];
          isOneToOne: false;
          referencedRelation: "document_request_items";
          referencedColumns: ["company_id", "id"];
        }];
      };
      document_review_events: {
        Row: DocumentReviewEvent;
        ComputedFields: never;
        Insert: Omit<DocumentReviewEvent, "id" | "created_at" | "actor_id" | "reason" | "expires_on"> & Partial<Pick<DocumentReviewEvent, "id" | "created_at" | "actor_id" | "reason" | "expires_on">>;
        Update: Partial<DocumentReviewEvent>;
        Relationships: [{
          foreignKeyName: "document_review_events_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "document_review_events_company_id_item_id_version_id_fkey";
          columns: ["company_id", "item_id", "version_id"];
          isOneToOne: false;
          referencedRelation: "document_versions";
          referencedColumns: ["company_id", "item_id", "id"];
        }];
      };
      supplier_upload_links: {
        Row: SupplierUploadLink;
        ComputedFields: never;
        Insert: Omit<SupplierUploadLink, "id" | "created_at" | "revoked_at"> & Partial<Pick<SupplierUploadLink, "id" | "created_at" | "revoked_at">>;
        Update: Partial<SupplierUploadLink>;
        Relationships: [{
          foreignKeyName: "supplier_upload_links_company_id_fkey";
          columns: ["company_id"];
          isOneToOne: false;
          referencedRelation: "companies";
          referencedColumns: ["id"];
        }, {
          foreignKeyName: "supplier_upload_links_company_id_request_id_fkey";
          columns: ["company_id", "request_id"];
          isOneToOne: false;
          referencedRelation: "document_requests";
          referencedColumns: ["company_id", "id"];
        }];
      };
    };
    Views: Record<never, never>;
    Functions: {
      workspace_document_page: {
        Args: {
          target_company: string;
          page_size: number;
          page_offset: number;
          requested_status?: string;
          search_query?: string;
        };
        Returns: Json;
      };
      workspace_document_snapshot: {
        Args: { target_company: string };
        Returns: Json;
      };
      workspace_expiry_page: {
        Args: { target_company: string; expiry_window: string; page_size: number; page_offset: number };
        Returns: Json;
      };
      workspace_report_page: {
        Args: { target_company: string; requested_kind: string; page_size: number; page_offset: number };
        Returns: Json;
      };
      enqueue_due_reminders: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      claim_due_reminders: {
        Args: { batch_size?: number };
        Returns: {
          id: string;
          company_id: string;
          request_id: string;
          item_id: string | null;
          recipient_email: string;
          recipient_kind: string;
          reminder_kind: string;
          scheduled_on: string;
          attempt: number;
          company_name: string;
          supplier_name: string;
          deadline: string | null;
          requirement_name: string | null;
          expires_on: string | null;
        }[];
      };
      complete_reminder_delivery: {
        Args: { delivery_id: string; outcome: string; failure_reason?: string | null };
        Returns: undefined;
      };
      create_reminder_supplier_upload_link: {
        Args: { delivery_id: string; token: string };
        Returns: string | null;
      };
      revoke_supplier_link_hash: {
        Args: { target_company: string; target_hash: string };
        Returns: undefined;
      };
      consume_supplier_portal_limit: {
        Args: { ip_key: string; token_key: string | null };
        Returns: boolean;
      };
      _store_document_version: {
        Args: {
          target_company: string;
          target_item: string;
          new_version: string;
          file_name: string;
          media_type: string;
          file_size: number;
          expiration: string | null;
          actor: string | null;
        };
        Returns: string;
      };
      create_document_request: {
        Args: { target_company: string; target_supplier: string; requirement_ids: string[]; submission_deadline?: string | null };
        Returns: string;
      };
      create_owner_workspace: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      create_company_invitation: {
        Args: { target_company: string; invite_email: string; invite_role: string; invite_token_hash: string };
        Returns: { invitation_id: string; invitation_expires_at: string }[];
      };
      list_company_invitations: {
        Args: { target_company: string };
        Returns: { id: string; email: string; role: string; created_at: string; expires_at: string }[];
      };
      list_company_members: {
        Args: { target_company: string };
        Returns: { name: string; role: string; joined_at: string }[];
      };
      preview_company_invitation: {
        Args: { invite_token_hash: string };
        Returns: { company_name: string; invite_email: string; invite_role: string; invitation_expires_at: string }[];
      };
      accept_company_invitation: {
        Args: { invite_token_hash: string };
        Returns: string;
      };
      revoke_company_invitation: {
        Args: { target_company: string; target_invitation: string };
        Returns: boolean;
      };
      record_document_upload: {
        Args: {
          target_company: string;
          target_item: string;
          new_version: string;
          file_name: string;
          media_type: string;
          file_size: number;
          expiration: string | null;
          submitted_by: string;
        };
        Returns: string;
      };
      record_supplier_document_upload: {
        Args: {
          target_company: string;
          target_item: string;
          new_version: string;
          file_name: string;
          media_type: string;
          file_size: number;
          expiration: string | null;
          link_hash: string;
        };
        Returns: string;
      };
      create_supplier_upload_link: {
        Args: { target_company: string; target_request: string };
        Returns: string;
      };
      revoke_supplier_upload_link: {
        Args: { target_company: string; target_link: string };
        Returns: undefined;
      };
      resolve_supplier_upload_link: {
        Args: { link_hash: string };
        Returns: { company_id: string; request_id: string; expires_at: string }[];
      };
      review_document: {
        Args: {
          target_company: string;
          target_item: string;
          target_version: string;
          next_status: string;
          decision_reason: string | null;
          revised_expiry: string | null;
        };
        Returns: undefined;
      };
      has_company_role: {
        Args: { target_company: string; allowed_roles: string[] };
        Returns: boolean;
      };
      has_company_membership_role: {
        Args: { target_company: string; allowed_roles: string[] };
        Returns: boolean;
      };
      company_workspace_active: {
        Args: { target_company: string };
        Returns: boolean;
      };
      company_plan_limits: {
        Args: { target_plan: string };
        Returns: { supplier_limit: number; member_limit: number; storage_limit_bytes: number }[];
      };
      company_plan_usage: {
        Args: { target_company: string };
        Returns: {
          plan: string;
          status: string;
          supplier_limit: number;
          member_limit: number;
          storage_limit_bytes: number;
          supplier_count: number;
          member_count: number;
          storage_used_bytes: number;
          trial_ends_at: string | null;
          current_period_end: string | null;
          cancel_at_period_end: boolean;
          grace_until: string | null;
        }[];
      };
      claim_company_checkout: {
        Args: { target_company: string; target_plan: string; expires_at: string; idempotency_key: string };
        Returns: string;
      };
      release_company_checkout: {
        Args: { target_company: string; target_key: string };
        Returns: undefined;
      };
      apply_company_subscription_event: {
        Args: {
          event_id: string;
          event_type: string;
          event_created: number;
          target_company: string;
          target_plan: string;
          subscription_id: string;
          customer_id: string;
          subscription_status: string;
          period_end: string;
          cancel_at_period_end: boolean;
        };
        Returns: string;
      };
      process_company_lifecycle: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      claim_due_company_deletions: {
        Args: { batch_size?: number };
        Returns: { company_id: string; lease_token: string; object_paths: string[] }[];
      };
      complete_company_deletion: {
        Args: { target_company: string; target_lease: string };
        Returns: boolean;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
