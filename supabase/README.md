# Database

Three migrations, applied in order:

| File | What it does |
| --- | --- |
| `0001_schema.sql` | profiles, projects, project_sections, brackets, lines, indexes, updated_at triggers, profile-on-signup trigger |
| `0002_rls.sql` | row level security and owner-only policies on every table |
| `0003_documents.sql` | `create_project`, `get_project_doc`, `save_project_doc` |

## Shape

```
auth.users 1─1 profiles
auth.users 1─n projects 1─6 project_sections
                projects 1─n brackets 1─n lines
```

- `projects` is the job (name, client, location, notes, currency, status).
- `project_sections` holds the per-band settings as JSON, one row per band, in
  display order. A band's settings differ from the next (a ton price, a mix),
  so they live together instead of as forty sparse columns.
- `brackets` and `lines` carry client-generated ids, so a line keeps its
  identity when the same project is opened on another device.
- `lines.data` is the line as the app holds it (a rebar line has a diameter, a
  finishing line has a band and a size), with `section_id` and `position`
  promoted to columns for ordering and filtering.

## Applying

SQL editor: paste each file in order and run it. Or, with the Supabase CLI:

```bash
supabase link --project-ref <ref>
supabase db push
```

Nothing here needs the service_role key at runtime; it is only useful for
administrative work outside the app.
