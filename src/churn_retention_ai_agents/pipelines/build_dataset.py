"""CLI entrypoint for building the local Churn Retention AI Agents dataset."""

from __future__ import annotations

from churn_retention_ai_agents.generation.synthetic import parse_args, run_generation


def main() -> None:
    run_generation(parse_args())


if __name__ == "__main__":
    main()
