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
    PostgrestVersion: "12.2.3"
  }
  public: {
    Tables: {
      analytics: {
        Row: {
          created_at: string | null
          event_data: Json | null
          event_type: string
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          event_data?: Json | null
          event_type: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          event_data?: Json | null
          event_type?: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          created_at: string
          description: string | null
          id: string
          setting_key: string
          setting_value: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          setting_key: string
          setting_value: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          setting_key?: string
          setting_value?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      auth_attempts: {
        Row: {
          attempt_type: string
          created_at: string | null
          email: string | null
          id: string
          ip_address: unknown
          success: boolean | null
        }
        ComputedFields: never
        Insert: {
          attempt_type: string
          created_at?: string | null
          email?: string | null
          id?: string
          ip_address: unknown
          success?: boolean | null
        }
        Update: {
          attempt_type?: string
          created_at?: string | null
          email?: string | null
          id?: string
          ip_address?: unknown
          success?: boolean | null
        }
        Relationships: []
      }
      background_user_permissions: {
        Row: {
          background_id: string
          can_use: boolean
          created_at: string
          created_by: string | null
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          background_id: string
          can_use?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          user_id: string
        }
        Update: {
          background_id?: string
          can_use?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "background_user_permissions_background_id_fkey"
            columns: ["background_id"]
            isOneToOne: false
            referencedRelation: "custom_backgrounds"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_backgrounds: {
        Row: {
          created_at: string
          description: string | null
          id: string
          image_url: string
          is_active: boolean
          name: string
          permission_level: string
          updated_at: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          image_url: string
          is_active?: boolean
          name: string
          permission_level?: string
          updated_at?: string
          uploaded_by: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string
          is_active?: boolean
          name?: string
          permission_level?: string
          updated_at?: string
          uploaded_by?: string
        }
        Relationships: []
      }
      domino_skins: {
        Row: {
          created_at: string
          created_by: string | null
          css_background: string | null
          id: string
          image_url: string | null
          is_active: boolean
          is_builtin: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          css_background?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_builtin?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          css_background?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_builtin?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      game_logs: {
        Row: {
          created_at: string
          current_turn: number | null
          event_data: NonNullable<Json>
          event_type: string
          game_id: string
          id: string
          lobby_id: string | null
          player_position: number | null
          user_id: string | null
          username: string | null
          wega_phase: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_turn?: number | null
          event_data?: NonNullable<Json>
          event_type: string
          game_id: string
          id?: string
          lobby_id?: string | null
          player_position?: number | null
          user_id?: string | null
          username?: string | null
          wega_phase?: string | null
        }
        Update: {
          created_at?: string
          current_turn?: number | null
          event_data?: NonNullable<Json>
          event_type?: string
          game_id?: string
          id?: string
          lobby_id?: string | null
          player_position?: number | null
          user_id?: string | null
          username?: string | null
          wega_phase?: string | null
        }
        Relationships: []
      }
      game_player_stats: {
        Row: {
          created_at: string
          game_id: string
          hard_slams_used: number
          id: string
          pips_remaining: number
          player_position: number
          points_scored: number
          turns_played: number
          user_id: string
          username: string | null
          won: boolean
          won_by_changa: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          game_id: string
          hard_slams_used?: number
          id?: string
          pips_remaining?: number
          player_position: number
          points_scored?: number
          turns_played?: number
          user_id: string
          username?: string | null
          won?: boolean
          won_by_changa?: boolean
        }
        Update: {
          created_at?: string
          game_id?: string
          hard_slams_used?: number
          id?: string
          pips_remaining?: number
          player_position?: number
          points_scored?: number
          turns_played?: number
          user_id?: string
          username?: string | null
          won?: boolean
          won_by_changa?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "game_player_stats_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "game_results"
            referencedColumns: ["game_id"]
          },
        ]
      }
      game_results: {
        Row: {
          game_id: string
          id: string
          is_blocked_game: boolean
          lobby_id: string
          played_at: string
          season_id: string | null
          winner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          game_id: string
          id?: string
          is_blocked_game?: boolean
          lobby_id: string
          played_at?: string
          season_id?: string | null
          winner_user_id?: string | null
        }
        Update: {
          game_id?: string
          id?: string
          is_blocked_game?: boolean
          lobby_id?: string
          played_at?: string
          season_id?: string | null
          winner_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_results_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      game_sync: {
        Row: {
          created_at: string | null
          current_player_turn: number | null
          game_id: string
          lobby_id: string
          public_state: Json | null
          status: string | null
          updated_at: string
          winner_position: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          current_player_turn?: number | null
          game_id: string
          lobby_id: string
          public_state?: Json | null
          status?: string | null
          updated_at?: string
          winner_position?: number | null
        }
        Update: {
          created_at?: string | null
          current_player_turn?: number | null
          game_id?: string
          lobby_id?: string
          public_state?: Json | null
          status?: string | null
          updated_at?: string
          winner_position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "game_sync_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: true
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          background_choice: string | null
          created_at: string
          current_player_turn: number
          domino_skin_css: string | null
          domino_skin_url: string | null
          game_state: NonNullable<Json>
          id: string
          lobby_id: string
          status: string
          table_background_url: string | null
          updated_at: string
          winner_position: number | null
        }
        ComputedFields: never
        Insert: {
          background_choice?: string | null
          created_at?: string
          current_player_turn?: number
          domino_skin_css?: string | null
          domino_skin_url?: string | null
          game_state: NonNullable<Json>
          id?: string
          lobby_id: string
          status?: string
          table_background_url?: string | null
          updated_at?: string
          winner_position?: number | null
        }
        Update: {
          background_choice?: string | null
          created_at?: string
          current_player_turn?: number
          domino_skin_css?: string | null
          domino_skin_url?: string | null
          game_state?: NonNullable<Json>
          id?: string
          lobby_id?: string
          status?: string
          table_background_url?: string | null
          updated_at?: string
          winner_position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "games_lobby_id_fkey"
            columns: ["lobby_id"]
            isOneToOne: false
            referencedRelation: "lobbies"
            referencedColumns: ["id"]
          },
        ]
      }
      glove_skins: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          image_url: string
          is_active: boolean
          name: string
          overlay_offset_x: number
          overlay_offset_y: number
          overlay_rotation: number
          overlay_scale: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          image_url: string
          is_active?: boolean
          name: string
          overlay_offset_x?: number
          overlay_offset_y?: number
          overlay_rotation?: number
          overlay_scale?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string
          is_active?: boolean
          name?: string
          overlay_offset_x?: number
          overlay_offset_y?: number
          overlay_rotation?: number
          overlay_scale?: number
          updated_at?: string
        }
        Relationships: []
      }
      invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          code: string
          created_at: string
          expires_at: string
          id: string
          invited_by: string | null
          invited_email: string
          status: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          invited_email: string
          status?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          invited_email?: string
          status?: string
        }
        Relationships: []
      }
      lobbies: {
        Row: {
          coin_reward: number
          created_at: string
          created_by: string
          created_by_username: string | null
          domino_skin_id: string | null
          game_mode: string
          hard_slam_enabled: boolean | null
          hard_slam_uses_per_player: number | null
          id: string
          max_players: number
          name: string
          player_count: number
          status: string
          updated_at: string
          wega_stake: number
        }
        ComputedFields: never
        Insert: {
          coin_reward?: number
          created_at?: string
          created_by: string
          created_by_username?: string | null
          domino_skin_id?: string | null
          game_mode?: string
          hard_slam_enabled?: boolean | null
          hard_slam_uses_per_player?: number | null
          id?: string
          max_players?: number
          name: string
          player_count?: number
          status?: string
          updated_at?: string
          wega_stake?: number
        }
        Update: {
          coin_reward?: number
          created_at?: string
          created_by?: string
          created_by_username?: string | null
          domino_skin_id?: string | null
          game_mode?: string
          hard_slam_enabled?: boolean | null
          hard_slam_uses_per_player?: number | null
          id?: string
          max_players?: number
          name?: string
          player_count?: number
          status?: string
          updated_at?: string
          wega_stake?: number
        }
        Relationships: [
          {
            foreignKeyName: "lobbies_domino_skin_id_fkey"
            columns: ["domino_skin_id"]
            isOneToOne: false
            referencedRelation: "domino_skins"
            referencedColumns: ["id"]
          },
        ]
      }
      lobby_players: {
        Row: {
          bot_name: string | null
          hard_slam_uses_remaining: number | null
          id: string
          is_bot: boolean | null
          joined_at: string
          lobby_id: string
          player_position: number
          user_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          bot_name?: string | null
          hard_slam_uses_remaining?: number | null
          id?: string
          is_bot?: boolean | null
          joined_at?: string
          lobby_id: string
          player_position: number
          user_id?: string | null
          username?: string | null
        }
        Update: {
          bot_name?: string | null
          hard_slam_uses_remaining?: number | null
          id?: string
          is_bot?: boolean | null
          joined_at?: string
          lobby_id?: string
          player_position?: number
          user_id?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lobby_players_lobby_id_fkey"
            columns: ["lobby_id"]
            isOneToOne: false
            referencedRelation: "lobbies"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_logs: {
        Row: {
          action: string
          created_at: string | null
          duration: string | null
          expires_at: string | null
          id: string
          moderator_id: string
          reason: string | null
          target_user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string | null
          duration?: string | null
          expires_at?: string | null
          id?: string
          moderator_id: string
          reason?: string | null
          target_user_id: string
        }
        Update: {
          action?: string
          created_at?: string | null
          duration?: string | null
          expires_at?: string | null
          id?: string
          moderator_id?: string
          reason?: string | null
          target_user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          coins: number
          created_at: string | null
          games_played: number | null
          games_won: number | null
          id: string
          invitation_code: string | null
          invited_by: string | null
          last_daily_bonus: string | null
          selected_glove_skin_id: string | null
          status: string | null
          updated_at: string | null
          user_id: string
          username: string
          win_streak: number
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          coins?: number
          created_at?: string | null
          games_played?: number | null
          games_won?: number | null
          id?: string
          invitation_code?: string | null
          invited_by?: string | null
          last_daily_bonus?: string | null
          selected_glove_skin_id?: string | null
          status?: string | null
          updated_at?: string | null
          user_id: string
          username: string
          win_streak?: number
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          coins?: number
          created_at?: string | null
          games_played?: number | null
          games_won?: number | null
          id?: string
          invitation_code?: string | null
          invited_by?: string | null
          last_daily_bonus?: string | null
          selected_glove_skin_id?: string | null
          status?: string | null
          updated_at?: string | null
          user_id?: string
          username?: string
          win_streak?: number
        }
        Relationships: [
          {
            foreignKeyName: "profiles_selected_glove_skin_id_fkey"
            columns: ["selected_glove_skin_id"]
            isOneToOne: false
            referencedRelation: "glove_skins"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          allowed: boolean
          permission_key: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed?: boolean
          permission_key: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          allowed?: boolean
          permission_key?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      seasons: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      table_background_settings: {
        Row: {
          background_url: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          background_url: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          background_url?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_bans: {
        Row: {
          banned_by: string
          created_at: string | null
          expires_at: string | null
          id: string
          is_permanent: boolean | null
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          banned_by: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_permanent?: boolean | null
          reason: string
          user_id: string
        }
        Update: {
          banned_by?: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_permanent?: boolean | null
          reason?: string
          user_id?: string
        }
        Relationships: []
      }
      user_favorite_backgrounds: {
        Row: {
          background_id: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          background_id: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          background_id?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_favorite_table_backgrounds: {
        Row: {
          background_url: string | null
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          background_url?: string | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          background_url?: string | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_glove_skins: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_enabled: boolean
          skin_id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          skin_id: string
          source?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          skin_id?: string
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_glove_skins_skin_id_fkey"
            columns: ["skin_id"]
            isOneToOne: false
            referencedRelation: "glove_skins"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          can_chat: boolean
          can_create_lobby: boolean
          can_hard_slam: boolean
          can_invite: boolean
          can_use_custom_backgrounds: boolean
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_chat?: boolean
          can_create_lobby?: boolean
          can_hard_slam?: boolean
          can_invite?: boolean
          can_use_custom_backgrounds?: boolean
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          can_chat?: boolean
          can_create_lobby?: boolean
          can_hard_slam?: boolean
          can_invite?: boolean
          can_use_custom_backgrounds?: boolean
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          assigned_at: string | null
          assigned_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          assigned_at?: string | null
          assigned_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wd_admin_log: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          details: Json | null
          id: number
          target: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          target?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          details?: Json | null
          id?: number
          target?: string | null
        }
        Relationships: []
      }
      wd_chat: {
        Row: {
          at: string
          id: number
          seat: number
          table_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: number
          seat: number
          table_id: string
          text: string
        }
        Update: {
          at?: string
          id?: number
          seat?: number
          table_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "wd_chat_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      wd_coin_ledger: {
        Row: {
          amount: number
          balance: number
          created_at: string
          hand_no: number | null
          id: number
          reason: string
          table_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance: number
          created_at?: string
          hand_no?: number | null
          id?: number
          reason: string
          table_id?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          balance?: number
          created_at?: string
          hand_no?: number | null
          id?: number
          reason?: string
          table_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wd_coin_ledger_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      wd_game_secret: {
        Row: {
          secret: NonNullable<Json>
          table_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          secret: NonNullable<Json>
          table_id: string
          updated_at?: string
        }
        Update: {
          secret?: NonNullable<Json>
          table_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wd_game_secret_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: true
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      wd_games: {
        Row: {
          gid: string
          hand_no: number
          rev: number
          state: NonNullable<Json>
          table_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          gid: string
          hand_no?: number
          rev?: number
          state: NonNullable<Json>
          table_id: string
          updated_at?: string
        }
        Update: {
          gid?: string
          hand_no?: number
          rev?: number
          state?: NonNullable<Json>
          table_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wd_games_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: true
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      wd_ghosts: {
        Row: {
          active: boolean
          changas: number
          coins: number
          created_at: string
          games: number
          id: string
          name: string
          wins: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          changas?: number
          coins?: number
          created_at?: string
          games?: number
          id?: string
          name: string
          wins?: number
        }
        Update: {
          active?: boolean
          changas?: number
          coins?: number
          created_at?: string
          games?: number
          id?: string
          name?: string
          wins?: number
        }
        Relationships: []
      }
      wd_hands: {
        Row: {
          hand_no: number
          seat: number
          table_id: string
          tiles: NonNullable<Json>
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          hand_no: number
          seat: number
          table_id: string
          tiles?: NonNullable<Json>
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          hand_no?: number
          seat?: number
          table_id?: string
          tiles?: NonNullable<Json>
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wd_hands_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      wd_players: {
        Row: {
          avatar: Json | null
          bonus_day: string | null
          changas: number
          coins: number
          created_at: string
          games: number
          name: string
          points: number
          status: string
          updated_at: string
          user_id: string
          wins: number
        }
        ComputedFields: never
        Insert: {
          avatar?: Json | null
          bonus_day?: string | null
          changas?: number
          coins?: number
          created_at?: string
          games?: number
          name: string
          points?: number
          status?: string
          updated_at?: string
          user_id: string
          wins?: number
        }
        Update: {
          avatar?: Json | null
          bonus_day?: string | null
          changas?: number
          coins?: number
          created_at?: string
          games?: number
          name?: string
          points?: number
          status?: string
          updated_at?: string
          user_id?: string
          wins?: number
        }
        Relationships: []
      }
      wd_restrictions: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          kind: string
          lifted_at: string | null
          lifted_by: string | null
          reason: string | null
          until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: number
          kind: string
          lifted_at?: string | null
          lifted_by?: string | null
          reason?: string | null
          until?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: number
          kind?: string
          lifted_at?: string | null
          lifted_by?: string | null
          reason?: string | null
          until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      wd_settings: {
        Row: {
          avatars_for_all: boolean
          bots_allowed: boolean
          chat_enabled: boolean
          daily_bonus: number
          emotes_enabled: boolean
          glide_enabled: boolean
          id: number
          maintenance: boolean
          mega_enabled: boolean
          online_allowed: boolean
          registration_open: boolean
          slam_enabled: boolean
          start_coins: number
          updated_at: string
          watch_enabled: boolean
          wega_claim_secs: number[]
          wega_enabled: boolean
          wega_stakes: number[]
        }
        ComputedFields: never
        Insert: {
          avatars_for_all?: boolean
          bots_allowed?: boolean
          chat_enabled?: boolean
          daily_bonus?: number
          emotes_enabled?: boolean
          glide_enabled?: boolean
          id?: number
          maintenance?: boolean
          mega_enabled?: boolean
          online_allowed?: boolean
          registration_open?: boolean
          slam_enabled?: boolean
          start_coins?: number
          updated_at?: string
          watch_enabled?: boolean
          wega_claim_secs?: number[]
          wega_enabled?: boolean
          wega_stakes?: number[]
        }
        Update: {
          avatars_for_all?: boolean
          bots_allowed?: boolean
          chat_enabled?: boolean
          daily_bonus?: number
          emotes_enabled?: boolean
          glide_enabled?: boolean
          id?: number
          maintenance?: boolean
          mega_enabled?: boolean
          online_allowed?: boolean
          registration_open?: boolean
          slam_enabled?: boolean
          start_coins?: number
          updated_at?: string
          watch_enabled?: boolean
          wega_claim_secs?: number[]
          wega_enabled?: boolean
          wega_stakes?: number[]
        }
        Relationships: []
      }
      wd_settings_secret: {
        Row: {
          id: number
          invite_code: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          invite_code?: string
        }
        Update: {
          id?: number
          invite_code?: string
        }
        Relationships: []
      }
      wd_tables: {
        Row: {
          active_at: string
          allow_watch: boolean
          bot_level: string
          claim_sec: number
          created_at: string
          host: string
          id: string
          look: NonNullable<Json>
          mode: string
          name: string
          pass_fee: number
          ready_all: boolean
          reason: string | null
          seats: NonNullable<Json>
          stake: number
          status: string
          target: number
        }
        ComputedFields: never
        Insert: {
          active_at?: string
          allow_watch?: boolean
          bot_level?: string
          claim_sec?: number
          created_at?: string
          host: string
          id?: string
          look?: NonNullable<Json>
          mode?: string
          name: string
          pass_fee?: number
          ready_all?: boolean
          reason?: string | null
          seats?: NonNullable<Json>
          stake?: number
          status?: string
          target?: number
        }
        Update: {
          active_at?: string
          allow_watch?: boolean
          bot_level?: string
          claim_sec?: number
          created_at?: string
          host?: string
          id?: string
          look?: NonNullable<Json>
          mode?: string
          name?: string
          pass_fee?: number
          ready_all?: boolean
          reason?: string | null
          seats?: NonNullable<Json>
          stake?: number
          status?: string
          target?: number
        }
        Relationships: []
      }
      wd_watchers: {
        Row: {
          hidden: boolean
          seen_at: string
          table_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hidden?: boolean
          seen_at?: string
          table_id: string
          user_id: string
        }
        Update: {
          hidden?: boolean
          seen_at?: string
          table_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wd_watchers_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "wd_tables"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      leaderboard_current_season: {
        Row: {
          changa_wins: number | null
          games_played: number | null
          hard_slams: number | null
          total_points: number | null
          turns: number | null
          user_id: string | null
          username: string | null
          wins: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _sec_board_keys: { Args: { _dominoes: Json }; Returns: string[] }
      _sec_caller_position: { Args: { _lobby_id: string }; Returns: number }
      _sec_classic_deal: {
        Args: { _gs: Json; _lobby_id: string }
        Returns: Json
      }
      _sec_fresh_wega_state: {
        Args: { _gs: Json; _lobby_id: string }
        Returns: Json
      }
      _sec_hand_pips: { Args: { _hand: Json }; Returns: number }
      _sec_is_fresh_classic_state: { Args: { _gs: Json }; Returns: boolean }
      _sec_is_fresh_wega_state: { Args: { _gs: Json }; Returns: boolean }
      _sec_is_lobby_creator: { Args: { _lobby_id: string }; Returns: boolean }
      _sec_lobby_settings: {
        Args: { _lobby_id: string }
        Returns: {
          coin_reward: number
          game_mode: string
          player_count: number
          wega_stake: number
        }[]
      }
      _sec_mask_state: {
        Args: { _gs: Json; _reveal: boolean; _visible: number[] }
        Returns: Json
      }
      _sec_ms_contains: {
        Args: { _a: string[]; _b: string[] }
        Returns: boolean
      }
      _sec_ms_equal: { Args: { _a: string[]; _b: string[] }; Returns: boolean }
      _sec_ms_minus: { Args: { _a: string[]; _b: string[] }; Returns: string[] }
      _sec_open_end_hits: {
        Args: { _a: number; _b: number; _gs: Json }
        Returns: number
      }
      _sec_open_values: { Args: { _gs: Json }; Returns: number[] }
      _sec_restore_keys: {
        Args: { _keys: string[]; _new: Json; _old: Json }
        Returns: Json
      }
      _sec_tile_key: { Args: { _t: Json }; Returns: string }
      _sec_tile_keys: { Args: { _arr: Json }; Returns: string[] }
      _sec_visible_positions: { Args: { _lobby_id: string }; Returns: number[] }
      _wega_build_claim_sequence: { Args: { _hands: Json }; Returns: Json }
      _wega_finalize_game: {
        Args: {
          _game_id: string
          _lobby_id: string
          _multiplier: number
          _reason: string
          _state: Json
          _winner_pos: number
        }
        Returns: Json
      }
      _wega_open_ends: {
        Args: { _board: Json }
        Returns: {
          ovalue: number
          ox: number
          oy: number
          src_x: number
          src_y: number
        }[]
      }
      _wega_resolve_actor: {
        Args: { _actor_override: number; _lobby_id: string }
        Returns: {
          actor_is_bot: boolean
          actor_pos: number
          actor_uid: string
        }[]
      }
      _wega_tail_values: {
        Args: { _board: Json }
        Returns: {
          tvalue: number
          tx: number
          ty: number
        }[]
      }
      admin_adjust_coins: {
        Args: { _amount: number; _mode: string; _target_user: string }
        Returns: number
      }
      admin_assign_glove_skin: {
        Args: { _skin_id: string; _target_user: string }
        Returns: undefined
      }
      admin_set_glove_skin_active: {
        Args: { _active: boolean; _skin_id: string }
        Returns: undefined
      }
      admin_set_user_glove_assignment: {
        Args: { _assignment_id: string; _enabled: boolean }
        Returns: undefined
      }
      admin_set_user_role: {
        Args: {
          _enabled: boolean
          _role: Database["public"]["Enums"]["app_role"]
          _target_user: string
        }
        Returns: undefined
      }
      can_moderate: { Args: { _user_id: string }; Returns: boolean }
      claim_daily_bonus: { Args: Record<PropertyKey, never>; Returns: number }
      classic_draw_tile: {
        Args: { _index?: number; _lobby_id: string; _position: number }
        Returns: Json
      }
      cleanup_expired_invitations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cleanup_expired_lobbies: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      delete_lobby_games: { Args: { _lobby_id: string }; Returns: undefined }
      get_active_season_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_co_player_glove_skins: {
        Args: { p_user_ids: string[] }
        Returns: {
          selected_glove_skin_id: string
          user_id: string
        }[]
      }
      get_email_by_username: { Args: { _username: string }; Returns: string }
      get_game_view: {
        Args: { _lobby_id: string; _referee?: boolean }
        Returns: Json
      }
      get_lobby_co_players: {
        Args: { p_lobby_id: string }
        Returns: {
          avatar_url: string
          coins: number
          selected_glove_skin_id: string
          status: string
          user_id: string
          username: string
        }[]
      }
      get_my_permissions: {
        Args: Record<PropertyKey, never>
        Returns: {
          allowed: boolean
          permission_key: string
        }[]
      }
      get_user_top_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      get_users_without_display_name: {
        Args: Record<PropertyKey, never>
        Returns: {
          user_id: string
          username: string
        }[]
      }
      has_permission: {
        Args: { _key: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_dev: { Args: { _user_id: string }; Returns: boolean }
      is_moderator: { Args: { _user_id: string }; Returns: boolean }
      log_game_event: {
        Args: {
          _current_turn?: number
          _event_data?: Json
          _event_type: string
          _game_id: string
          _lobby_id: string
          _player_position?: number
          _wega_phase?: string
        }
        Returns: string
      }
      recalc_lobby_player_count: {
        Args: { _lobby_id: string }
        Returns: undefined
      }
      recalculate_profile_game_stats: {
        Args: { _user_id: string }
        Returns: undefined
      }
      record_game_outcome: {
        Args: {
          _game_id: string
          _is_blocked: boolean
          _lobby_id: string
          _players: Json
          _winner_user_id: string
        }
        Returns: boolean
      }
      reset_season_stats: { Args: { _season_id: string }; Returns: number }
      set_selected_glove_skin: {
        Args: { _skin_id: string }
        Returns: undefined
      }
      start_new_season: { Args: { _name: string }; Returns: string }
      transfer_coins: {
        Args: { _amount: number; _from_user: string; _to_user: string }
        Returns: undefined
      }
      update_game_state_for_lobby: {
        Args: {
          _current_player_turn: number
          _game_state: Json
          _lobby_id: string
        }
        Returns: undefined
      }
      user_in_lobby: { Args: { _lobby_id: string }; Returns: boolean }
      validate_game_move: {
        Args: { _game_id: string; _move_data: Json; _player_position: number }
        Returns: boolean
      }
      validate_invitation_code: {
        Args: { _code: string; _email?: string }
        Returns: Json
      }
      wd_book_coins: {
        Args: {
          _amount: number
          _hand?: number
          _reason: string
          _table?: string
          _uid: string
        }
        Returns: number
      }
      wd_close_idle: { Args: { _before: string }; Returns: number }
      wd_commit_game: {
        Args: {
          _book: Json
          _gid: string
          _hand_no: number
          _hands: Json
          _public: Json
          _rev: number
          _secret: Json
          _stats: Json
          _table: string
          _table_patch: Json
        }
        Returns: number
      }
      wd_is_mod: { Args: { _uid: string }; Returns: boolean }
      wd_is_staff: { Args: { _uid: string }; Returns: boolean }
      wd_may_watch: { Args: { _table: string; _uid: string }; Returns: boolean }
      wd_plays_at: { Args: { _table: string; _uid: string }; Returns: boolean }
      wd_restricted: { Args: { _kind: string; _uid: string }; Returns: boolean }
      wd_seated: { Args: { _table: string; _uid: string }; Returns: boolean }
      wd_set_seats: {
        Args: { _expected: Json; _seats: Json; _table: string }
        Returns: boolean
      }
      wega_advance_claim: { Args: { _lobby_id: string }; Returns: Json }
      wega_claim_boneyard_tile: {
        Args: {
          _actor_position?: number
          _lobby_id: string
          _tile_index: number
        }
        Returns: Json
      }
      wega_claim_current: {
        Args: { _actor_position?: number; _lobby_id: string }
        Returns: Json
      }
      wega_claim_starter:
        | { Args: { _hand_index: number; _lobby_id: string }; Returns: Json }
        | {
            Args: {
              _actor_position?: number
              _hand_index: number
              _lobby_id: string
            }
            Returns: Json
          }
      wega_pass: {
        Args: { _actor_position?: number; _lobby_id: string }
        Returns: Json
      }
      wega_settle: {
        Args: { _lobby_id: string; _payload: Json }
        Returns: undefined
      }
      wega_submit_move: {
        Args: {
          _actor_position?: number
          _flipped: boolean
          _hand_index: number
          _lobby_id: string
          _orientation: string
          _x: number
          _y: number
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user" | "dev"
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
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user", "dev"],
    },
  },
} as const
