// AI CLI 공식 설치 안내. 앱이 CLI를 찾지 못하면 이 주소로 보내 준다.
// 주소·명령은 각 회사 공식 문서 기준(2026-12-07 확인). 바뀌면 여기만 고친다.
export interface CliInstallInfo {
  /** 보이는 이름 */
  label: string;
  /** 공식 설치 안내 페이지 */
  url: string;
  /** Windows PowerShell 설치 명령(공식 문서의 권장 방법) */
  command: string;
  /** 설치 후 로그인할 때 터미널에서 실행할 명령 */
  login: string;
}

export const CLI_INSTALL: Record<string, CliInstallInfo> = {
  claude: {
    label: "Claude Code",
    url: "https://code.claude.com/docs/en/setup",
    command: "irm https://claude.ai/install.ps1 | iex",
    login: "claude",
  },
  codex: {
    label: "Codex CLI",
    url: "https://developers.openai.com/codex/cli/",
    command: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
    login: "codex",
  },
};

export interface CliStatus {
  id: string;
  label: string;
  found: boolean;
  resolved_path: string | null;
  version: string | null;
  error: string | null;
}
