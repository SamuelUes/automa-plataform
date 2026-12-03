export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      actions: {
        Row: {
          action_type: string
          approved_by: string | null
          case_id: string | null
          completed_at: string | null
          conversation_id: string | null
          created_at: string
          decision_id: string | null
          error_data: NonNullable<Json>
          id: string
          idempotency_key: string | null
          input_data: NonNullable<Json>
          message_id: string | null
          n8n_execution_id: string | null
          organization_id: string
          output_data: NonNullable<Json>
          requested_by: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["action_status"]
          workflow_id: string | null
          workflow_name: string | null
        }
        ComputedFields: never
        Insert: {
          action_type: string
          approved_by?: string | null
          case_id?: string | null
          completed_at?: string | null
          conversation_id?: string | null
          created_at?: string
          decision_id?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          input_data?: NonNullable<Json>
          message_id?: string | null
          n8n_execution_id?: string | null
          organization_id: string
          output_data?: NonNullable<Json>
          requested_by?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["action_status"]
          workflow_id?: string | null
          workflow_name?: string | null
        }
        Update: {
          action_type?: string
          approved_by?: string | null
          case_id?: string | null
          completed_at?: string | null
          conversation_id?: string | null
          created_at?: string
          decision_id?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          input_data?: NonNullable<Json>
          message_id?: string | null
          n8n_execution_id?: string | null
          organization_id?: string
          output_data?: NonNullable<Json>
          requested_by?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["action_status"]
          workflow_id?: string | null
          workflow_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "actions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_decision_fk"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "authority_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflow_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_runs: {
        Row: {
          case_id: string | null
          completed_at: string | null
          created_at: string
          id: string
          input_tokens: number | null
          latency_ms: number | null
          metadata: NonNullable<Json>
          model: string | null
          organization_id: string
          output_tokens: number | null
          prompt: string | null
          provider: string | null
          response: string | null
          status: Database["public"]["Enums"]["workflow_status"]
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          metadata?: NonNullable<Json>
          model?: string | null
          organization_id: string
          output_tokens?: number | null
          prompt?: string | null
          provider?: string | null
          response?: string | null
          status?: Database["public"]["Enums"]["workflow_status"]
        }
        Update: {
          case_id?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          metadata?: NonNullable<Json>
          model?: string | null
          organization_id?: string
          output_tokens?: number | null
          prompt?: string | null
          provider?: string | null
          response?: string | null
          status?: Database["public"]["Enums"]["workflow_status"]
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      approvals: {
        Row: {
          action_id: string | null
          case_id: string | null
          comment: string | null
          decision: Json | null
          id: string
          organization_id: string
          requested_at: string
          requested_from: string | null
          responded_at: string | null
          status: Database["public"]["Enums"]["approval_status"]
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          case_id?: string | null
          comment?: string | null
          decision?: Json | null
          id?: string
          organization_id: string
          requested_at?: string
          requested_from?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
        }
        Update: {
          action_id?: string | null
          case_id?: string | null
          comment?: string | null
          decision?: Json | null
          id?: string
          organization_id?: string
          requested_at?: string
          requested_from?: string | null
          responded_at?: string | null
          status?: Database["public"]["Enums"]["approval_status"]
        }
        Relationships: [
          {
            foreignKeyName: "approvals_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approvals_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approvals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approvals_requested_from_fkey"
            columns: ["requested_from"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_memories: {
        Row: {
          confidence: number
          content: string
          created_at: string
          created_by: string | null
          department_id: string | null
          embedding: string | null
          expires_at: string | null
          fts: unknown
          id: string
          idempotency_key: string
          kind: string
          last_used_at: string | null
          organization_id: string
          scope: string
          source_conversation_id: string | null
          source_message_id: string | null
          status: string
          subject_refs: NonNullable<Json>
          superseded_by: string | null
          updated_at: string
          use_count: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number
          content: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          embedding?: string | null
          expires_at?: string | null
          fts?: never
          id?: string
          idempotency_key: string
          kind: string
          last_used_at?: string | null
          organization_id: string
          scope: string
          source_conversation_id?: string | null
          source_message_id?: string | null
          status?: string
          subject_refs?: NonNullable<Json>
          superseded_by?: string | null
          updated_at?: string
          use_count?: number
          user_id?: string | null
        }
        Update: {
          confidence?: number
          content?: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          embedding?: string | null
          expires_at?: string | null
          fts?: never
          id?: string
          idempotency_key?: string
          kind?: string
          last_used_at?: string | null
          organization_id?: string
          scope?: string
          source_conversation_id?: string | null
          source_message_id?: string | null
          status?: string
          subject_refs?: NonNullable<Json>
          superseded_by?: string | null
          updated_at?: string
          use_count?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_memories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_source_conversation_id_fkey"
            columns: ["source_conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "assistant_memories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_memories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_orchestration_plans: {
        Row: {
          capability: string | null
          completed_at: string | null
          confirmation_status: string
          conversation_id: string
          created_at: string
          created_by: string | null
          current_step: string | null
          error_data: NonNullable<Json>
          id: string
          idempotency_key: string
          intent_kind: string
          max_retries: number
          max_steps: number
          normalized_request: NonNullable<Json>
          organization_id: string
          parent_workflow_execution_id: string | null
          plan_json: NonNullable<Json>
          policy_snapshot: NonNullable<Json>
          request_id: string
          requires_confirmation: boolean
          result_summary: NonNullable<Json>
          runtime_version: string
          started_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capability?: string | null
          completed_at?: string | null
          confirmation_status?: string
          conversation_id: string
          created_at?: string
          created_by?: string | null
          current_step?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key: string
          intent_kind: string
          max_retries?: number
          max_steps?: number
          normalized_request?: NonNullable<Json>
          organization_id: string
          parent_workflow_execution_id?: string | null
          plan_json?: NonNullable<Json>
          policy_snapshot?: NonNullable<Json>
          request_id: string
          requires_confirmation?: boolean
          result_summary?: NonNullable<Json>
          runtime_version?: string
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          capability?: string | null
          completed_at?: string | null
          confirmation_status?: string
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          current_step?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          intent_kind?: string
          max_retries?: number
          max_steps?: number
          normalized_request?: NonNullable<Json>
          organization_id?: string
          parent_workflow_execution_id?: string | null
          plan_json?: NonNullable<Json>
          policy_snapshot?: NonNullable<Json>
          request_id?: string
          requires_confirmation?: boolean
          result_summary?: NonNullable<Json>
          runtime_version?: string
          started_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_orchestration_plans_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_plans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_plans_parent_workflow_execution_id_fkey"
            columns: ["parent_workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_orchestration_tasks: {
        Row: {
          action_type: string | null
          attempt_count: number
          capability_version: string
          completed_at: string | null
          confirmation_challenge: string | null
          confirmation_expires_at: string | null
          confirmation_status: string
          confirmed_at: string | null
          confirmed_by: string | null
          conversation_id: string
          created_at: string
          depends_on: NonNullable<Json>
          error_data: NonNullable<Json>
          id: string
          idempotency_key: string
          input_data: NonNullable<Json>
          max_attempts: number
          organization_id: string
          parent_workflow_execution_id: string
          plan_id: string
          plan_record_id: string | null
          requires_approval: boolean
          result_data: NonNullable<Json>
          source_request_id: string | null
          started_at: string | null
          status: string
          task_id: string
          tool_call_id: string | null
          updated_at: string
          workflow_code: string
        }
        ComputedFields: never
        Insert: {
          action_type?: string | null
          attempt_count?: number
          capability_version?: string
          completed_at?: string | null
          confirmation_challenge?: string | null
          confirmation_expires_at?: string | null
          confirmation_status?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          conversation_id: string
          created_at?: string
          depends_on?: NonNullable<Json>
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key: string
          input_data?: NonNullable<Json>
          max_attempts?: number
          organization_id: string
          parent_workflow_execution_id: string
          plan_id: string
          plan_record_id?: string | null
          requires_approval?: boolean
          result_data?: NonNullable<Json>
          source_request_id?: string | null
          started_at?: string | null
          status?: string
          task_id: string
          tool_call_id?: string | null
          updated_at?: string
          workflow_code: string
        }
        Update: {
          action_type?: string | null
          attempt_count?: number
          capability_version?: string
          completed_at?: string | null
          confirmation_challenge?: string | null
          confirmation_expires_at?: string | null
          confirmation_status?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          conversation_id?: string
          created_at?: string
          depends_on?: NonNullable<Json>
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          input_data?: NonNullable<Json>
          max_attempts?: number
          organization_id?: string
          parent_workflow_execution_id?: string
          plan_id?: string
          plan_record_id?: string | null
          requires_approval?: boolean
          result_data?: NonNullable<Json>
          source_request_id?: string | null
          started_at?: string | null
          status?: string
          task_id?: string
          tool_call_id?: string | null
          updated_at?: string
          workflow_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_orchestration_tasks_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_tasks_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_tasks_parent_workflow_execution_id_fkey"
            columns: ["parent_workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_tasks_plan_record_id_fkey"
            columns: ["plan_record_id"]
            isOneToOne: false
            referencedRelation: "assistant_orchestration_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_orchestration_tasks_source_request_id_fkey"
            columns: ["source_request_id"]
            isOneToOne: false
            referencedRelation: "assistant_requests"
            referencedColumns: ["request_id"]
          },
        ]
      }
      assistant_request_progress: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          label: string
          metadata: NonNullable<Json>
          organization_id: string
          progress_order: number
          request_id: string
          source_channel: string
          status: string
          updated_at: string
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          label: string
          metadata?: NonNullable<Json>
          organization_id: string
          progress_order?: number
          request_id: string
          source_channel: string
          status: string
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          label?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          progress_order?: number
          request_id?: string
          source_channel?: string
          status?: string
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_request_progress_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_request_progress_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_request_progress_workflow_execution_id_fkey"
            columns: ["workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_requests: {
        Row: {
          analysis_refs: NonNullable<Json>
          completed_at: string | null
          context_id: string | null
          context_version: number | null
          conversation_id: string
          created_at: string
          error_data: NonNullable<Json>
          idempotency_key: string
          input_summary: string
          intent_kind: string | null
          organization_id: string
          parent_plan_id: string | null
          parent_request_id: string | null
          parent_workflow_execution_id: string | null
          plan_id: string | null
          request_id: string
          response_message_id: string | null
          route: string | null
          runtime_version: string
          source_channel: string
          source_message_id: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_refs?: NonNullable<Json>
          completed_at?: string | null
          context_id?: string | null
          context_version?: number | null
          conversation_id: string
          created_at?: string
          error_data?: NonNullable<Json>
          idempotency_key: string
          input_summary?: string
          intent_kind?: string | null
          organization_id: string
          parent_plan_id?: string | null
          parent_request_id?: string | null
          parent_workflow_execution_id?: string | null
          plan_id?: string | null
          request_id?: string
          response_message_id?: string | null
          route?: string | null
          runtime_version?: string
          source_channel?: string
          source_message_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          analysis_refs?: NonNullable<Json>
          completed_at?: string | null
          context_id?: string | null
          context_version?: number | null
          conversation_id?: string
          created_at?: string
          error_data?: NonNullable<Json>
          idempotency_key?: string
          input_summary?: string
          intent_kind?: string | null
          organization_id?: string
          parent_plan_id?: string | null
          parent_request_id?: string | null
          parent_workflow_execution_id?: string | null
          plan_id?: string | null
          request_id?: string
          response_message_id?: string | null
          route?: string | null
          runtime_version?: string
          source_channel?: string
          source_message_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_requests_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "context"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_parent_request_id_fkey"
            columns: ["parent_request_id"]
            isOneToOne: false
            referencedRelation: "assistant_requests"
            referencedColumns: ["request_id"]
          },
          {
            foreignKeyName: "assistant_requests_parent_workflow_execution_id_fkey"
            columns: ["parent_workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_response_message_id_fkey"
            columns: ["response_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action_id: string | null
          case_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          event_type: string
          id: string
          metadata: NonNullable<Json>
          new_data: Json | null
          organization_id: string | null
          previous_data: Json | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          case_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          new_data?: Json | null
          organization_id?: string | null
          previous_data?: Json | null
          user_id?: string | null
        }
        Update: {
          action_id?: string | null
          case_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          new_data?: Json | null
          organization_id?: string | null
          previous_data?: Json | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      authority_decisions: {
        Row: {
          action_id: string | null
          action_type: string
          authorized: boolean
          case_id: string | null
          conversation_id: string | null
          correlation_id: string | null
          created_at: string
          decision: string
          evidence: NonNullable<Json>
          expected_version: number | null
          id: string
          idempotency_key: string
          organization_id: string
          playbook_version: string | null
          reason: string
          requires_approval: boolean
          rule: string | null
          rule_version: string | null
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          action_type: string
          authorized: boolean
          case_id?: string | null
          conversation_id?: string | null
          correlation_id?: string | null
          created_at?: string
          decision: string
          evidence?: NonNullable<Json>
          expected_version?: number | null
          id?: string
          idempotency_key: string
          organization_id: string
          playbook_version?: string | null
          reason: string
          requires_approval?: boolean
          rule?: string | null
          rule_version?: string | null
        }
        Update: {
          action_id?: string | null
          action_type?: string
          authorized?: boolean
          case_id?: string | null
          conversation_id?: string | null
          correlation_id?: string | null
          created_at?: string
          decision?: string
          evidence?: NonNullable<Json>
          expected_version?: number | null
          id?: string
          idempotency_key?: string
          organization_id?: string
          playbook_version?: string | null
          reason?: string
          requires_approval?: boolean
          rule?: string | null
          rule_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "authority_decisions_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_decisions_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_decisions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_decisions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_connections: {
        Row: {
          access_token_encrypted: string | null
          calendars: NonNullable<Json>
          created_at: string
          department_id: string | null
          id: string
          idempotency_key: string
          last_error: Json | null
          last_synced_at: string | null
          oauth_finalize_token_hash: string | null
          oauth_initiated_by: string | null
          oauth_scope: string | null
          organization_id: string
          owner_type: string
          provider: string
          provider_account_email: string | null
          provider_account_id: string | null
          refresh_token_encrypted: string | null
          status: string
          sync_cursor: string | null
          token_expires_at: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted?: string | null
          calendars?: NonNullable<Json>
          created_at?: string
          department_id?: string | null
          id?: string
          idempotency_key: string
          last_error?: Json | null
          last_synced_at?: string | null
          oauth_finalize_token_hash?: string | null
          oauth_initiated_by?: string | null
          oauth_scope?: string | null
          organization_id: string
          owner_type?: string
          provider: string
          provider_account_email?: string | null
          provider_account_id?: string | null
          refresh_token_encrypted?: string | null
          status?: string
          sync_cursor?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_token_encrypted?: string | null
          calendars?: NonNullable<Json>
          created_at?: string
          department_id?: string | null
          id?: string
          idempotency_key?: string
          last_error?: Json | null
          last_synced_at?: string | null
          oauth_finalize_token_hash?: string | null
          oauth_initiated_by?: string | null
          oauth_scope?: string | null
          organization_id?: string
          owner_type?: string
          provider?: string
          provider_account_email?: string | null
          provider_account_id?: string | null
          refresh_token_encrypted?: string | null
          status?: string
          sync_cursor?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendar_connections_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_event_projections: {
        Row: {
          calendar_event_id: string
          connection_id: string
          created_at: string
          created_by_action_id: string | null
          external_calendar_id: string | null
          external_event_id: string | null
          external_updated_at: string | null
          id: string
          last_error: Json | null
          last_synced_at: string | null
          organization_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          calendar_event_id: string
          connection_id: string
          created_at?: string
          created_by_action_id?: string | null
          external_calendar_id?: string | null
          external_event_id?: string | null
          external_updated_at?: string | null
          id?: string
          last_error?: Json | null
          last_synced_at?: string | null
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          calendar_event_id?: string
          connection_id?: string
          created_at?: string
          created_by_action_id?: string | null
          external_calendar_id?: string | null
          external_event_id?: string | null
          external_updated_at?: string | null
          id?: string
          last_error?: Json | null
          last_synced_at?: string | null
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_event_projections_calendar_event_id_fkey"
            columns: ["calendar_event_id"]
            isOneToOne: false
            referencedRelation: "calendar_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_event_projections_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "calendar_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_event_projections_created_by_action_id_fkey"
            columns: ["created_by_action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_event_projections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          all_day: boolean
          attendees: NonNullable<Json>
          calendar_id: string
          case_id: string | null
          connection_id: string | null
          created_at: string
          created_by_action_id: string | null
          description: string | null
          end_at: string
          event_type: string
          external_calendar_id: string | null
          external_event_id: string | null
          external_updated_at: string | null
          follow_up_id: string | null
          id: string
          idempotency_key: string
          location: string | null
          meeting_provider: string | null
          meeting_url: string | null
          organization_id: string
          organizer: NonNullable<Json>
          raw: NonNullable<Json>
          recurrence: string | null
          start_at: string
          status: string
          time_zone: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          all_day?: boolean
          attendees?: NonNullable<Json>
          calendar_id: string
          case_id?: string | null
          connection_id?: string | null
          created_at?: string
          created_by_action_id?: string | null
          description?: string | null
          end_at: string
          event_type?: string
          external_calendar_id?: string | null
          external_event_id?: string | null
          external_updated_at?: string | null
          follow_up_id?: string | null
          id?: string
          idempotency_key: string
          location?: string | null
          meeting_provider?: string | null
          meeting_url?: string | null
          organization_id: string
          organizer?: NonNullable<Json>
          raw?: NonNullable<Json>
          recurrence?: string | null
          start_at: string
          status?: string
          time_zone?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          all_day?: boolean
          attendees?: NonNullable<Json>
          calendar_id?: string
          case_id?: string | null
          connection_id?: string | null
          created_at?: string
          created_by_action_id?: string | null
          description?: string | null
          end_at?: string
          event_type?: string
          external_calendar_id?: string | null
          external_event_id?: string | null
          external_updated_at?: string | null
          follow_up_id?: string | null
          id?: string
          idempotency_key?: string
          location?: string | null
          meeting_provider?: string | null
          meeting_url?: string | null
          organization_id?: string
          organizer?: NonNullable<Json>
          raw?: NonNullable<Json>
          recurrence?: string | null
          start_at?: string
          status?: string
          time_zone?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_calendar_id_fkey"
            columns: ["calendar_id"]
            isOneToOne: false
            referencedRelation: "calendars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "calendar_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_created_by_action_id_fkey"
            columns: ["created_by_action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_follow_up_id_fkey"
            columns: ["follow_up_id"]
            isOneToOne: false
            referencedRelation: "follow_ups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      calendars: {
        Row: {
          calendar_type: string
          created_at: string
          department_id: string | null
          id: string
          is_active: boolean
          metadata: NonNullable<Json>
          name: string
          organization_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          calendar_type: string
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name: string
          organization_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          calendar_type?: string
          created_at?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name?: string
          organization_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendars_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendars_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendars_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      cases: {
        Row: {
          assigned_to: string | null
          case_number: number
          closed_at: string | null
          contact_id: string | null
          created_at: string
          current_action_id: string | null
          department_id: string | null
          description: string | null
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          priority: Database["public"]["Enums"]["priority_level"]
          requires_approval: boolean
          requires_human: boolean
          resolved_at: string | null
          source: string | null
          source_id: string | null
          status: Database["public"]["Enums"]["case_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          case_number?: never
          closed_at?: string | null
          contact_id?: string | null
          created_at?: string
          current_action_id?: string | null
          department_id?: string | null
          description?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          priority?: Database["public"]["Enums"]["priority_level"]
          requires_approval?: boolean
          requires_human?: boolean
          resolved_at?: string | null
          source?: string | null
          source_id?: string | null
          status?: Database["public"]["Enums"]["case_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          case_number?: never
          closed_at?: string | null
          contact_id?: string | null
          created_at?: string
          current_action_id?: string | null
          department_id?: string | null
          description?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          priority?: Database["public"]["Enums"]["priority_level"]
          requires_approval?: boolean
          requires_human?: boolean
          resolved_at?: string | null
          source?: string | null
          source_id?: string | null
          status?: Database["public"]["Enums"]["case_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cases_assigned_member_same_org"
            columns: ["organization_id", "assigned_to"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "cases_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cases_department_same_org"
            columns: ["organization_id", "department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "cases_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      commands: {
        Row: {
          action_id: string | null
          command_type: string
          created_at: string
          decision_id: string
          id: string
          idempotency_key: string
          organization_id: string
          payload: NonNullable<Json>
          status: string
          workflow_code: string
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          command_type: string
          created_at?: string
          decision_id: string
          id?: string
          idempotency_key: string
          organization_id: string
          payload?: NonNullable<Json>
          status?: string
          workflow_code: string
        }
        Update: {
          action_id?: string | null
          command_type?: string
          created_at?: string
          decision_id?: string
          id?: string
          idempotency_key?: string
          organization_id?: string
          payload?: NonNullable<Json>
          status?: string
          workflow_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "commands_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commands_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "authority_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commands_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          company: string | null
          created_at: string
          email: string | null
          id: string
          metadata: NonNullable<Json>
          name: string | null
          organization_id: string
          phone: string | null
          physical_address: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string
          email?: string | null
          id?: string
          metadata?: NonNullable<Json>
          name?: string | null
          organization_id: string
          phone?: string | null
          physical_address?: string | null
          updated_at?: string
        }
        Update: {
          company?: string | null
          created_at?: string
          email?: string | null
          id?: string
          metadata?: NonNullable<Json>
          name?: string | null
          organization_id?: string
          phone?: string | null
          physical_address?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      context: {
        Row: {
          case_id: string | null
          content_json: NonNullable<Json>
          context_type: string
          conversation_id: string
          created_at: string
          id: string
          organization_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          content_json?: NonNullable<Json>
          context_type?: string
          conversation_id: string
          created_at?: string
          id?: string
          organization_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          case_id?: string | null
          content_json?: NonNullable<Json>
          context_type?: string
          conversation_id?: string
          created_at?: string
          id?: string
          organization_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "context_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "context_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "context_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          active_inactivity_timer_id: string | null
          case_id: string | null
          closed_at: string | null
          context: NonNullable<Json>
          conversation_type: string
          created_at: string
          id: string
          inactivity_deadline_at: string | null
          inactivity_generation: number
          inactivity_notice_sent_at: string | null
          is_show: boolean
          last_activity_at: string | null
          organization_id: string
          paused_at: string | null
          pending_intent: NonNullable<Json>
          status: Database["public"]["Enums"]["conversation_status"]
          title: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          active_inactivity_timer_id?: string | null
          case_id?: string | null
          closed_at?: string | null
          context?: NonNullable<Json>
          conversation_type?: string
          created_at?: string
          id?: string
          inactivity_deadline_at?: string | null
          inactivity_generation?: number
          inactivity_notice_sent_at?: string | null
          is_show?: boolean
          last_activity_at?: string | null
          organization_id: string
          paused_at?: string | null
          pending_intent?: NonNullable<Json>
          status?: Database["public"]["Enums"]["conversation_status"]
          title?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          active_inactivity_timer_id?: string | null
          case_id?: string | null
          closed_at?: string | null
          context?: NonNullable<Json>
          conversation_type?: string
          created_at?: string
          id?: string
          inactivity_deadline_at?: string | null
          inactivity_generation?: number
          inactivity_notice_sent_at?: string | null
          is_show?: boolean
          last_activity_at?: string | null
          organization_id?: string
          paused_at?: string | null
          pending_intent?: NonNullable<Json>
          status?: Database["public"]["Enums"]["conversation_status"]
          title?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      creations: {
        Row: {
          byte_size: number | null
          case_id: string | null
          checksum: string | null
          completed_at: string | null
          context_snapshot: NonNullable<Json>
          conversation_id: string | null
          created_at: string
          created_by: string | null
          creation_type: string
          email_id: string | null
          error_data: NonNullable<Json>
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          mime_type: string | null
          model: string | null
          organization_id: string
          output_json: NonNullable<Json>
          parent_creation_id: string | null
          prompt: string | null
          provider: string | null
          source_message_id: string | null
          status: Database["public"]["Enums"]["action_status"]
          storage_path: string | null
          title: string | null
          updated_at: string
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          byte_size?: number | null
          case_id?: string | null
          checksum?: string | null
          completed_at?: string | null
          context_snapshot?: NonNullable<Json>
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          creation_type: string
          email_id?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          model?: string | null
          organization_id: string
          output_json?: NonNullable<Json>
          parent_creation_id?: string | null
          prompt?: string | null
          provider?: string | null
          source_message_id?: string | null
          status?: Database["public"]["Enums"]["action_status"]
          storage_path?: string | null
          title?: string | null
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Update: {
          byte_size?: number | null
          case_id?: string | null
          checksum?: string | null
          completed_at?: string | null
          context_snapshot?: NonNullable<Json>
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          creation_type?: string
          email_id?: string | null
          error_data?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          model?: string | null
          organization_id?: string
          output_json?: NonNullable<Json>
          parent_creation_id?: string | null
          prompt?: string | null
          provider?: string | null
          source_message_id?: string | null
          status?: Database["public"]["Enums"]["action_status"]
          storage_path?: string | null
          title?: string | null
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "creations_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_parent_creation_id_fkey"
            columns: ["parent_creation_id"]
            isOneToOne: false
            referencedRelation: "creations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creations_workflow_execution_id_fkey"
            columns: ["workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      delegations: {
        Row: {
          assigned_by: string | null
          assigned_to: string
          case_id: string
          completed_at: string | null
          created_at: string
          department_id: string | null
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          reason: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          assigned_to: string
          case_id: string
          completed_at?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          reason?: string | null
          status?: string
        }
        Update: {
          assigned_by?: string | null
          assigned_to?: string
          case_id?: string
          completed_at?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          reason?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "delegations_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_assigned_member_same_org"
            columns: ["organization_id", "assigned_to"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "delegations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delegations_department_same_org"
            columns: ["organization_id", "department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "delegations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_attempts: {
        Row: {
          action_id: string | null
          attempt_number: number
          attempted_at: string
          channel: string
          destination: string | null
          error_message: string | null
          external_id: string | null
          id: string
          idempotency_key: string
          organization_id: string
          response_data: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          attempt_number: number
          attempted_at?: string
          channel: string
          destination?: string | null
          error_message?: string | null
          external_id?: string | null
          id?: string
          idempotency_key: string
          organization_id: string
          response_data?: NonNullable<Json>
          status: string
        }
        Update: {
          action_id?: string | null
          attempt_number?: number
          attempted_at?: string
          channel?: string
          destination?: string | null
          error_message?: string | null
          external_id?: string | null
          id?: string
          idempotency_key?: string
          organization_id?: string
          response_data?: NonNullable<Json>
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_attempts_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      departments: {
        Row: {
          created_at: string
          description: string | null
          email: string | null
          id: string
          is_active: boolean
          metadata: NonNullable<Json>
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "departments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      document_analyses: {
        Row: {
          analysis_request: string | null
          analysis_result: NonNullable<Json>
          byte_size: number
          checksum: string | null
          completed_at: string | null
          conversation_id: string | null
          created_at: string
          document_id: string | null
          error_data: NonNullable<Json>
          expires_at: string
          extracted_metadata: NonNullable<Json>
          id: string
          metadata: NonNullable<Json>
          mime_type: string
          organization_id: string
          original_name: string
          parent_workflow_execution_id: string | null
          processing_status: string
          request_id: string | null
          source_message_id: string | null
          storage_path: string
          updated_at: string
          uploaded_by: string | null
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_request?: string | null
          analysis_result?: NonNullable<Json>
          byte_size: number
          checksum?: string | null
          completed_at?: string | null
          conversation_id?: string | null
          created_at?: string
          document_id?: string | null
          error_data?: NonNullable<Json>
          expires_at?: string
          extracted_metadata?: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          mime_type: string
          organization_id: string
          original_name: string
          parent_workflow_execution_id?: string | null
          processing_status?: string
          request_id?: string | null
          source_message_id?: string | null
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
          workflow_execution_id?: string | null
        }
        Update: {
          analysis_request?: string | null
          analysis_result?: NonNullable<Json>
          byte_size?: number
          checksum?: string | null
          completed_at?: string | null
          conversation_id?: string | null
          created_at?: string
          document_id?: string | null
          error_data?: NonNullable<Json>
          expires_at?: string
          extracted_metadata?: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          mime_type?: string
          organization_id?: string
          original_name?: string
          parent_workflow_execution_id?: string | null
          processing_status?: string
          request_id?: string | null
          source_message_id?: string | null
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_analyses_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_parent_workflow_execution_id_fkey"
            columns: ["parent_workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "assistant_requests"
            referencedColumns: ["request_id"]
          },
          {
            foreignKeyName: "document_analyses_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_analyses_workflow_execution_id_fkey"
            columns: ["workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          byte_size: number
          case_id: string | null
          checksum: string
          contact_id: string | null
          created_at: string
          id: string
          mime_type: string
          organization_id: string
          original_name: string
          storage_path: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          byte_size: number
          case_id?: string | null
          checksum: string
          contact_id?: string | null
          created_at?: string
          id?: string
          mime_type: string
          organization_id: string
          original_name: string
          storage_path: string
          uploaded_by: string
        }
        Update: {
          byte_size?: number
          case_id?: string | null
          checksum?: string
          contact_id?: string | null
          created_at?: string
          id?: string
          mime_type?: string
          organization_id?: string
          original_name?: string
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      email_attachments: {
        Row: {
          byte_size: number
          created_at: string
          email_id: string
          id: string
          metadata: NonNullable<Json>
          mime_type: string
          organization_id: string
          original_name: string
          processing_status: string
          storage_path: string
          updated_at: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          byte_size: number
          created_at?: string
          email_id: string
          id?: string
          metadata?: NonNullable<Json>
          mime_type: string
          organization_id: string
          original_name: string
          processing_status?: string
          storage_path: string
          updated_at?: string
          uploaded_by: string
        }
        Update: {
          byte_size?: number
          created_at?: string
          email_id?: string
          id?: string
          metadata?: NonNullable<Json>
          mime_type?: string
          organization_id?: string
          original_name?: string
          processing_status?: string
          storage_path?: string
          updated_at?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_attachments_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_attachments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      email_automation_rules: {
        Row: {
          action_config: NonNullable<Json>
          action_type: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          idempotency_key: string
          last_triggered_at: string | null
          match_conditions: NonNullable<Json>
          name: string
          organization_id: string
          status: string
          trigger_type: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action_config?: NonNullable<Json>
          action_type?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          idempotency_key: string
          last_triggered_at?: string | null
          match_conditions?: NonNullable<Json>
          name: string
          organization_id: string
          status?: string
          trigger_type?: string
          updated_at?: string
          version?: number
        }
        Update: {
          action_config?: NonNullable<Json>
          action_type?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          idempotency_key?: string
          last_triggered_at?: string | null
          match_conditions?: NonNullable<Json>
          name?: string
          organization_id?: string
          status?: string
          trigger_type?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_automation_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_automation_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_case_candidates: {
        Row: {
          case_id: string | null
          contact_email: string
          contact_id: string | null
          created_at: string
          email_ids: string[]
          id: string
          idempotency_key: string
          linked_email_count: number
          organization_id: string
          outcome: string
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          contact_email: string
          contact_id?: string | null
          created_at?: string
          email_ids?: string[]
          id?: string
          idempotency_key: string
          linked_email_count?: number
          organization_id: string
          outcome: string
        }
        Update: {
          case_id?: string | null
          contact_email?: string
          contact_id?: string | null
          created_at?: string
          email_ids?: string[]
          id?: string
          idempotency_key?: string
          linked_email_count?: number
          organization_id?: string
          outcome?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_case_candidates_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_case_candidates_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_case_candidates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_case_links: {
        Row: {
          case_id: string
          created_at: string
          created_by: string | null
          email_id: string
          id: string
          idempotency_key: string
          organization_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          created_by?: string | null
          email_id: string
          id?: string
          idempotency_key: string
          organization_id: string
          source?: string
        }
        Update: {
          case_id?: string
          created_at?: string
          created_by?: string | null
          email_id?: string
          id?: string
          idempotency_key?: string
          organization_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_case_links_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_case_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_case_links_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_case_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_connections: {
        Row: {
          access_token_encrypted: string | null
          created_at: string
          department_id: string | null
          id: string
          idempotency_key: string
          last_error: Json | null
          last_synced_at: string | null
          oauth_finalize_token_hash: string | null
          oauth_initiated_by: string | null
          oauth_scope: string | null
          organization_id: string
          owner_type: string
          provider: string
          provider_account_email: string | null
          provider_account_id: string | null
          refresh_token_encrypted: string | null
          status: string
          sync_cursor: string | null
          token_expires_at: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          idempotency_key: string
          last_error?: Json | null
          last_synced_at?: string | null
          oauth_finalize_token_hash?: string | null
          oauth_initiated_by?: string | null
          oauth_scope?: string | null
          organization_id: string
          owner_type?: string
          provider: string
          provider_account_email?: string | null
          provider_account_id?: string | null
          refresh_token_encrypted?: string | null
          status?: string
          sync_cursor?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_token_encrypted?: string | null
          created_at?: string
          department_id?: string | null
          id?: string
          idempotency_key?: string
          last_error?: Json | null
          last_synced_at?: string | null
          oauth_finalize_token_hash?: string | null
          oauth_initiated_by?: string | null
          oauth_scope?: string | null
          organization_id?: string
          owner_type?: string
          provider?: string
          provider_account_email?: string | null
          provider_account_id?: string | null
          refresh_token_encrypted?: string | null
          status?: string
          sync_cursor?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_connections_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      email_drafts: {
        Row: {
          approved_at: string | null
          bcc_addresses: string[]
          body: string
          case_id: string | null
          cc_addresses: string[]
          command_id: string | null
          conversation_id: string | null
          created_at: string
          email_id: string | null
          id: string
          metadata: NonNullable<Json>
          model: string | null
          organization_id: string
          provider: string
          sent_at: string | null
          status: string
          subject: string | null
          to_address: string | null
          updated_at: string
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          bcc_addresses?: string[]
          body: string
          case_id?: string | null
          cc_addresses?: string[]
          command_id?: string | null
          conversation_id?: string | null
          created_at?: string
          email_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          model?: string | null
          organization_id: string
          provider?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          to_address?: string | null
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Update: {
          approved_at?: string | null
          bcc_addresses?: string[]
          body?: string
          case_id?: string | null
          cc_addresses?: string[]
          command_id?: string | null
          conversation_id?: string | null
          created_at?: string
          email_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          model?: string | null
          organization_id?: string
          provider?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          to_address?: string | null
          updated_at?: string
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_drafts_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_drafts_command_id_fkey"
            columns: ["command_id"]
            isOneToOne: false
            referencedRelation: "commands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_drafts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_drafts_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_drafts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_threads: {
        Row: {
          case_id: string | null
          created_at: string
          external_thread_id: string | null
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          participants: NonNullable<Json>
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          created_at?: string
          external_thread_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          participants?: NonNullable<Json>
          subject?: string | null
          updated_at?: string
        }
        Update: {
          case_id?: string | null
          created_at?: string
          external_thread_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          participants?: NonNullable<Json>
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_threads_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_threads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      emails: {
        Row: {
          bcc: NonNullable<Json>
          body_html: string | null
          body_text: string | null
          case_id: string | null
          cc: NonNullable<Json>
          created_at: string
          department_id: string | null
          direction: Database["public"]["Enums"]["email_direction"]
          email_connection_id: string | null
          evaluation: string
          external_message_id: string | null
          headers: NonNullable<Json>
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          received_at: string | null
          recipients: NonNullable<Json>
          sender: NonNullable<Json>
          sent_at: string | null
          subject: string | null
          thread_id: string | null
        }
        ComputedFields: never
        Insert: {
          bcc?: NonNullable<Json>
          body_html?: string | null
          body_text?: string | null
          case_id?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          department_id?: string | null
          direction: Database["public"]["Enums"]["email_direction"]
          email_connection_id?: string | null
          evaluation?: string
          external_message_id?: string | null
          headers?: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          received_at?: string | null
          recipients?: NonNullable<Json>
          sender?: NonNullable<Json>
          sent_at?: string | null
          subject?: string | null
          thread_id?: string | null
        }
        Update: {
          bcc?: NonNullable<Json>
          body_html?: string | null
          body_text?: string | null
          case_id?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          department_id?: string | null
          direction?: Database["public"]["Enums"]["email_direction"]
          email_connection_id?: string | null
          evaluation?: string
          external_message_id?: string | null
          headers?: NonNullable<Json>
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          received_at?: string | null
          recipients?: NonNullable<Json>
          sender?: NonNullable<Json>
          sent_at?: string | null
          subject?: string | null
          thread_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "emails_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_email_connection_id_fkey"
            columns: ["email_connection_id"]
            isOneToOne: false
            referencedRelation: "email_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "email_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      evaluations: {
        Row: {
          case_id: string | null
          confidence: number | null
          created_at: string
          decision: string | null
          email_id: string | null
          evaluation_type: string
          id: string
          input_data: NonNullable<Json>
          model: string | null
          organization_id: string
          output_data: NonNullable<Json>
          priority: Database["public"]["Enums"]["priority_level"] | null
          reasoning: string | null
          requires_approval: boolean | null
          requires_human: boolean | null
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          confidence?: number | null
          created_at?: string
          decision?: string | null
          email_id?: string | null
          evaluation_type: string
          id?: string
          input_data?: NonNullable<Json>
          model?: string | null
          organization_id: string
          output_data?: NonNullable<Json>
          priority?: Database["public"]["Enums"]["priority_level"] | null
          reasoning?: string | null
          requires_approval?: boolean | null
          requires_human?: boolean | null
        }
        Update: {
          case_id?: string | null
          confidence?: number | null
          created_at?: string
          decision?: string | null
          email_id?: string | null
          evaluation_type?: string
          id?: string
          input_data?: NonNullable<Json>
          model?: string | null
          organization_id?: string
          output_data?: NonNullable<Json>
          priority?: Database["public"]["Enums"]["priority_level"] | null
          reasoning?: string | null
          requires_approval?: boolean | null
          requires_human?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "evaluations_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evaluations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      external_references: {
        Row: {
          created_at: string
          entity_id: string
          entity_type: string
          external_id: string
          external_url: string | null
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          provider: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id: string
          entity_type: string
          external_id: string
          external_url?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id: string
          provider: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          entity_type?: string
          external_id?: string
          external_url?: string | null
          id?: string
          metadata?: NonNullable<Json>
          organization_id?: string
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_references_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      follow_ups: {
        Row: {
          attempt_count: number
          case_id: string
          completed_at: string | null
          created_at: string
          id: string
          last_attempt_at: string | null
          metadata: NonNullable<Json>
          organization_id: string
          reason: string | null
          scheduled_for: string
          status: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          case_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          metadata?: NonNullable<Json>
          organization_id: string
          reason?: string | null
          scheduled_for: string
          status?: string
        }
        Update: {
          attempt_count?: number
          case_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          metadata?: NonNullable<Json>
          organization_id?: string
          reason?: string | null
          scheduled_for?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "follow_ups_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "follow_ups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          channel: string
          content: string | null
          content_json: Json | null
          context_id: string | null
          conversation_id: string
          created_at: string
          id: string
          metadata: NonNullable<Json>
          request_id: string | null
          request_plan_id: string | null
          request_task_id: string | null
          role: Database["public"]["Enums"]["message_role"]
          sender_type: Database["public"]["Enums"]["sender_type"]
          user_id: string | null
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string
          content?: string | null
          content_json?: Json | null
          context_id?: string | null
          conversation_id: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          request_id?: string | null
          request_plan_id?: string | null
          request_task_id?: string | null
          role: Database["public"]["Enums"]["message_role"]
          sender_type: Database["public"]["Enums"]["sender_type"]
          user_id?: string | null
          workflow_execution_id?: string | null
        }
        Update: {
          channel?: string
          content?: string | null
          content_json?: Json | null
          context_id?: string | null
          conversation_id?: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          request_id?: string | null
          request_plan_id?: string | null
          request_task_id?: string | null
          role?: Database["public"]["Enums"]["message_role"]
          sender_type?: Database["public"]["Enums"]["sender_type"]
          user_id?: string | null
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "context"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workflow_execution_id_fkey"
            columns: ["workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          archived_at: string | null
          body: string | null
          created_at: string
          dedupe_key: string | null
          department_id: string | null
          entity_id: string | null
          entity_type: string | null
          id: string
          metadata: NonNullable<Json>
          notification_type: string
          organization_id: string
          read_at: string | null
          title: string
          user_id: string | null
          whatsapp_batch_id: string | null
          whatsapp_delivered: boolean
          whatsapp_message_sid: string | null
          whatsapp_sent_at: string | null
          whatsapp_status: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          department_id?: string | null
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          notification_type: string
          organization_id: string
          read_at?: string | null
          title: string
          user_id?: string | null
          whatsapp_batch_id?: string | null
          whatsapp_delivered?: boolean
          whatsapp_message_sid?: string | null
          whatsapp_sent_at?: string | null
          whatsapp_status?: string | null
        }
        Update: {
          archived_at?: string | null
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          department_id?: string | null
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: NonNullable<Json>
          notification_type?: string
          organization_id?: string
          read_at?: string | null
          title?: string
          user_id?: string | null
          whatsapp_batch_id?: string | null
          whatsapp_delivered?: boolean
          whatsapp_message_sid?: string | null
          whatsapp_sent_at?: string | null
          whatsapp_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          department_id: string | null
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          organization_id: string
          role: Database["public"]["Enums"]["user_role"]
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          department_id?: string | null
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role?: Database["public"]["Enums"]["user_role"]
          status?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          department_id?: string | null
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["user_role"]
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_department_same_org"
            columns: ["organization_id", "department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "organization_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          department_id: string | null
          invited_by: string | null
          is_active: boolean
          organization_id: string
          role: Database["public"]["Enums"]["user_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          department_id?: string | null
          invited_by?: string | null
          is_active?: boolean
          organization_id: string
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          department_id?: string | null
          invited_by?: string | null
          is_active?: boolean
          organization_id?: string
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_department_same_org"
            columns: ["organization_id", "department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "organization_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          settings: NonNullable<Json>
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          settings?: NonNullable<Json>
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          settings?: NonNullable<Json>
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          key: string
          request_count: number
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          key: string
          request_count?: number
          window_started_at?: string
        }
        Update: {
          key?: string
          request_count?: number
          window_started_at?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          auth_provider: string
          avatar_url: string | null
          created_at: string
          department_id: string | null
          email: string | null
          full_name: string | null
          id: string
          is_active: boolean
          organization_id: string | null
          role: Database["public"]["Enums"]["user_role"]
          settings: NonNullable<Json>
          updated_at: string
          whatsapp_phone: string | null
        }
        ComputedFields: never
        Insert: {
          auth_provider?: string
          avatar_url?: string | null
          created_at?: string
          department_id?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          is_active?: boolean
          organization_id?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          settings?: NonNullable<Json>
          updated_at?: string
          whatsapp_phone?: string | null
        }
        Update: {
          auth_provider?: string
          avatar_url?: string | null
          created_at?: string
          department_id?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          is_active?: boolean
          organization_id?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          settings?: NonNullable<Json>
          updated_at?: string
          whatsapp_phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "users_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_user_contexts: {
        Row: {
          created_at: string
          organization_id: string | null
          phone: string
          selection_state: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id?: string | null
          phone: string
          selection_state?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string | null
          phone?: string
          selection_state?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_user_contexts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_user_contexts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_definition_templates: {
        Row: {
          catalog_key: string
          code: string
          created_at: string
          description: string | null
          is_active: boolean
          manual_execution: boolean
          n8n_workflow_id: string | null
          name: string
          updated_at: string
          webhook_path: string | null
        }
        ComputedFields: never
        Insert: {
          catalog_key: string
          code: string
          created_at?: string
          description?: string | null
          is_active?: boolean
          manual_execution?: boolean
          n8n_workflow_id?: string | null
          name: string
          updated_at?: string
          webhook_path?: string | null
        }
        Update: {
          catalog_key?: string
          code?: string
          created_at?: string
          description?: string | null
          is_active?: boolean
          manual_execution?: boolean
          n8n_workflow_id?: string | null
          name?: string
          updated_at?: string
          webhook_path?: string | null
        }
        Relationships: []
      }
      workflow_definitions: {
        Row: {
          code: string
          configuration: NonNullable<Json>
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          n8n_workflow_id: string | null
          name: string
          organization_id: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          configuration?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          n8n_workflow_id?: string | null
          name: string
          organization_id?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          code?: string
          configuration?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          n8n_workflow_id?: string | null
          name?: string
          organization_id?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "workflow_definitions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_events: {
        Row: {
          case_id: string | null
          created_at: string
          event_data: NonNullable<Json>
          event_type: string
          id: string
          idempotency_key: string | null
          organization_id: string
          workflow_execution_id: string | null
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          created_at?: string
          event_data?: NonNullable<Json>
          event_type: string
          id?: string
          idempotency_key?: string | null
          organization_id: string
          workflow_execution_id?: string | null
        }
        Update: {
          case_id?: string | null
          created_at?: string
          event_data?: NonNullable<Json>
          event_type?: string
          id?: string
          idempotency_key?: string | null
          organization_id?: string
          workflow_execution_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workflow_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_events_workflow_execution_id_fkey"
            columns: ["workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_executions: {
        Row: {
          action_id: string | null
          case_id: string | null
          command_id: string | null
          correlation_id: string | null
          decision_id: string | null
          error_data: NonNullable<Json>
          finished_at: string | null
          id: string
          idempotency_key: string | null
          input_data: NonNullable<Json>
          n8n_execution_id: string | null
          orchestration_id: string | null
          organization_id: string | null
          output_data: NonNullable<Json>
          parent_workflow_execution_id: string | null
          request_id: string | null
          source_message_id: string | null
          started_at: string
          status: Database["public"]["Enums"]["workflow_status"]
          tool_call_id: string | null
          trigger_type: string | null
          workflow_code: string | null
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          action_id?: string | null
          case_id?: string | null
          command_id?: string | null
          correlation_id?: string | null
          decision_id?: string | null
          error_data?: NonNullable<Json>
          finished_at?: string | null
          id?: string
          idempotency_key?: string | null
          input_data?: NonNullable<Json>
          n8n_execution_id?: string | null
          orchestration_id?: string | null
          organization_id?: string | null
          output_data?: NonNullable<Json>
          parent_workflow_execution_id?: string | null
          request_id?: string | null
          source_message_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["workflow_status"]
          tool_call_id?: string | null
          trigger_type?: string | null
          workflow_code?: string | null
          workflow_id?: string | null
        }
        Update: {
          action_id?: string | null
          case_id?: string | null
          command_id?: string | null
          correlation_id?: string | null
          decision_id?: string | null
          error_data?: NonNullable<Json>
          finished_at?: string | null
          id?: string
          idempotency_key?: string | null
          input_data?: NonNullable<Json>
          n8n_execution_id?: string | null
          orchestration_id?: string | null
          organization_id?: string | null
          output_data?: NonNullable<Json>
          parent_workflow_execution_id?: string | null
          request_id?: string | null
          source_message_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["workflow_status"]
          tool_call_id?: string | null
          trigger_type?: string | null
          workflow_code?: string | null
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workflow_executions_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_command_fk"
            columns: ["command_id"]
            isOneToOne: false
            referencedRelation: "commands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_decision_fk"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "authority_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_parent_workflow_execution_id_fkey"
            columns: ["parent_workflow_execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflow_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_runtime_status: {
        Row: {
          available: boolean
          created_at: string
          last_changed_at: string
          last_synced_at: string
          organization_id: string
          status: string
          updated_at: string
          workflow_code: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          available?: boolean
          created_at?: string
          last_changed_at?: string
          last_synced_at?: string
          organization_id: string
          status?: string
          updated_at?: string
          workflow_code: string
          workflow_id: string
        }
        Update: {
          available?: boolean
          created_at?: string
          last_changed_at?: string
          last_synced_at?: string
          organization_id?: string
          status?: string
          updated_at?: string
          workflow_code?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_runtime_status_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_runtime_status_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: true
            referencedRelation: "workflow_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_organization_invitation: {
        Args: { p_invitation_id: string }
        Returns: boolean
      }
      accept_pending_organization_invitations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      check_rate_limit: {
        Args: { p_key: string; p_limit?: number; p_window_seconds?: number }
        Returns: boolean
      }
      consume_auth_rate_limit: {
        Args: { p_identifier: string; p_scope: string }
        Returns: boolean
      }
      create_audit_log: {
        Args: {
          p_action_id?: string
          p_case_id?: string
          p_entity_id?: string
          p_entity_type?: string
          p_event_type: string
          p_metadata?: Json
          p_new_data?: Json
          p_organization_id: string
          p_previous_data?: Json
        }
        Returns: string
      }
      current_user_organization_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      current_user_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      decline_organization_invitation: {
        Args: { p_invitation_id: string }
        Returns: boolean
      }
      get_pending_approvals: {
        Args: { p_limit?: number }
        Returns: {
          action_id: string | null
          case_id: string | null
          comment: string | null
          decision: Json | null
          id: string
          organization_id: string
          requested_at: string
          requested_from: string | null
          responded_at: string | null
          status: Database["public"]["Enums"]["approval_status"]
        }[]
        SetofOptions: {
          from: "*"
          to: "approvals"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_pending_cases: {
        Args: { p_limit?: number }
        Returns: {
          assigned_to: string | null
          case_number: number
          closed_at: string | null
          contact_id: string | null
          created_at: string
          current_action_id: string | null
          department_id: string | null
          description: string | null
          id: string
          metadata: NonNullable<Json>
          organization_id: string
          priority: Database["public"]["Enums"]["priority_level"]
          requires_approval: boolean
          requires_human: boolean
          resolved_at: string | null
          source: string | null
          source_id: string | null
          status: Database["public"]["Enums"]["case_status"]
          title: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "cases"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_workflow_dashboard_stats: {
        Args: { p_days?: number; p_organization_id: string }
        Returns: {
          avg_duration_ms: number
          errors: number
          events: number
          executions: number
          last_run: string
          last_status: string
          workflow_id: string
        }[]
      }
      is_org_admin:
        | { Args: Record<PropertyKey, never>; Returns: boolean }
        | { Args: { p_organization_id: string }; Returns: boolean }
      is_org_member: { Args: { p_organization_id: string }; Returns: boolean }
      is_org_member_text: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      is_org_owner: { Args: { p_organization_id: string }; Returns: boolean }
      match_assistant_memories: {
        Args: {
          p_department_id: string
          p_limit?: number
          p_organization_id: string
          p_query_embedding: string
          p_query_text: string
          p_user_id: string
        }
        Returns: {
          confidence: number
          content: string
          id: string
          kind: string
          scope: string
          score: number
          similarity: number
          subject_refs: Json
        }[]
      }
      org_member_role: {
        Args: { p_organization_id: string }
        Returns: Database["public"]["Enums"]["user_role"]
      }
      process_email_case_candidate: {
        Args: {
          p_case_description: string
          p_case_title: string
          p_contact_email: string
          p_contact_name: string
          p_email_ids: string[]
          p_idempotency_key: string
          p_organization_id: string
          p_priority: Database["public"]["Enums"]["priority_level"]
          p_reuse_case_id: string
          p_thread_refs: string[]
          p_topic_decision: string
        }
        Returns: Json
      }
      provision_organization: {
        Args: {
          p_initial_department_name?: string
          p_name: string
          p_slug: string
          p_timezone?: string
        }
        Returns: string
      }
      replace_email_draft_creation: {
        Args: {
          p_case_id: string
          p_context_snapshot: Json
          p_conversation_id: string
          p_created_by: string
          p_email_id: string
          p_idempotency_key: string
          p_metadata: Json
          p_organization_id: string
          p_previous_draft_id: string
          p_prompt: string
          p_title: string
        }
        Returns: string
      }
      set_email_case_links: {
        Args: { p_case_id: string; p_email_ids: string[] }
        Returns: {
          case_id: string
          email_id: string
        }[]
      }
      shares_active_organization_with: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      shares_org_with_user: { Args: { p_user_id: string }; Returns: boolean }
      touch_assistant_memories: {
        Args: { p_ids: string[] }
        Returns: undefined
      }
    }
    Enums: {
      action_status:
        | "pending"
        | "queued"
        | "running"
        | "completed"
        | "failed"
        | "cancelled"
        | "expired"
      approval_status:
        | "pending"
        | "approved"
        | "rejected"
        | "expired"
        | "cancelled"
      case_status:
        | "new"
        | "evaluating"
        | "waiting_human"
        | "waiting_approval"
        | "approved"
        | "rejected"
        | "delegated"
        | "in_progress"
        | "waiting_customer"
        | "follow_up"
        | "resolved"
        | "waiting_verification"
        | "closed"
        | "cancelled"
      conversation_status: "active" | "archived" | "closed" | "paused"
      email_direction: "inbound" | "outbound"
      message_role: "user" | "assistant" | "system" | "tool"
      priority_level: "low" | "normal" | "high" | "urgent" | "critical"
      sender_type: "human" | "ai" | "system" | "workflow"
      user_role: "owner" | "admin" | "manager" | "agent" | "viewer"
      workflow_status:
        | "running"
        | "success"
        | "failed"
        | "cancelled"
        | "waiting"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      action_status: [
        "pending",
        "queued",
        "running",
        "completed",
        "failed",
        "cancelled",
        "expired",
      ],
      approval_status: [
        "pending",
        "approved",
        "rejected",
        "expired",
        "cancelled",
      ],
      case_status: [
        "new",
        "evaluating",
        "waiting_human",
        "waiting_approval",
        "approved",
        "rejected",
        "delegated",
        "in_progress",
        "waiting_customer",
        "follow_up",
        "resolved",
        "waiting_verification",
        "closed",
        "cancelled",
      ],
      conversation_status: ["active", "archived", "closed", "paused"],
      email_direction: ["inbound", "outbound"],
      message_role: ["user", "assistant", "system", "tool"],
      priority_level: ["low", "normal", "high", "urgent", "critical"],
      sender_type: ["human", "ai", "system", "workflow"],
      user_role: ["owner", "admin", "manager", "agent", "viewer"],
      workflow_status: ["running", "success", "failed", "cancelled", "waiting"],
    },
  },
} as const

export type CaseStatus = Database["public"]["Enums"]["case_status"];
export type PriorityLevel = Database["public"]["Enums"]["priority_level"];
