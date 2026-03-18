export interface ToolInput {
  name: string;
  description: string;
  pathTemplate: string;
}

export const CLUSTER_NAMES = [
  'issue_tracking',
  'code_management',
  'messaging',
  'knowledge_base',
  'project_management',
  'team_management',
  'file_management',
  'integrations',
  'automation',
  'general',
] as const;

export type ClusterName = (typeof CLUSTER_NAMES)[number];

// Tier 1: path-based regex
const PATH_RULES: [RegExp, ClusterName][] = [
  [/issues|tickets|bugs/i, 'issue_tracking'],
  [/\/pulls?|reviews?|merge/i, 'code_management'],
  [/repos?|branches|commits|releases|tags/i, 'code_management'],
  [/messages|channels|conversations/i, 'messaging'],
  [/pages|databases|blocks/i, 'knowledge_base'],
  [/projects|milestones|sprints/i, 'project_management'],
  [/users|members|teams|orgs/i, 'team_management'],
  [/files|attachments|uploads/i, 'file_management'],
  [/webhooks|events|hooks/i, 'integrations'],
  [/actions|workflows|runs/i, 'automation'],
];

// Tier 2: keyword on name+description
const KEYWORD_RULES: [string[], ClusterName][] = [
  [['issue', 'ticket', 'bug', 'defect', 'triage'], 'issue_tracking'],
  [['repo', 'repository', 'branch', 'commit', 'pull request', 'merge', 'release'], 'code_management'],
  [['message', 'channel', 'send', 'chat', 'dm', 'slack', 'thread'], 'messaging'],
  [['page', 'database', 'block', 'document', 'notion', 'wiki', 'note'], 'knowledge_base'],
  [['project', 'milestone', 'sprint', 'roadmap', 'cycle', 'linear', 'backlog'], 'project_management'],
  [['user', 'member', 'team', 'org', 'permission', 'role', 'assign'], 'team_management'],
  [['file', 'attachment', 'upload', 'download', 'asset'], 'file_management'],
  [['webhook', 'event', 'trigger', 'integration', 'hook', 'callback'], 'integrations'],
  [['action', 'workflow', 'run', 'pipeline', 'ci', 'schedule'], 'automation'],
];

export function assignCluster(tool: ToolInput): ClusterName {
  // Tier 1: path regex
  for (const [regex, cluster] of PATH_RULES) {
    if (regex.test(tool.pathTemplate)) return cluster;
  }

  // Tier 2: keyword match on name + description
  const haystack = `${tool.name} ${tool.description}`.toLowerCase();
  for (const [keywords, cluster] of KEYWORD_RULES) {
    if (keywords.some((kw) => haystack.includes(kw))) return cluster;
  }

  // Tier 3: fallback
  return 'general';
}
