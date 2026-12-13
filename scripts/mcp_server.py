"""MCP server: lets Claude (or any MCP client) search the decisions locally.

Registered for this project in .mcp.json. Tools:
  search_decisions   hybrid BM25 + semantic search, with filters
  graph_local_search search + GraphRAG expansion (neighbours, issues, laws, topics)
  graph_global_search topic-level answers from the community reports
  get_decision       full text + graph links of one decision
  list_topics        all topic communities
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mcp.server.mcpserver import MCPServer  # noqa: E402  (mcp 2.x)

from rag_search import Engine  # noqa: E402

mcp = MCPServer("land-registry-decisions")
_engine = None


def eng():
    global _engine
    if _engine is None:
        _engine = Engine()
    return _engine


def _filters(office, outcome, decider, issue, year_from, year_to):
    f = dict(office=office, outcome=outcome, decider=decider, issue=issue, year_from=year_from, year_to=year_to)
    return {k: v for k, v in f.items() if v}


@mcp.tool()
def search_decisions(query: str, k: int = 8, semantic: bool = True, office: str = "", outcome: str = "",
                     decider: str = "", issue: str = "", year_from: int = 0, year_to: int = 0) -> dict:
    """Search Israel's Land Registry publications: rulings of the supervisors of land registration (condominium disputes),
    appeals under s.121 of the Land Law, registration and settlement procedures, statutes by section and activity reports.
    Hebrew queries work best. office: ירושלים/תל אביב/חיפה/פתח תקווה/נתניה/רחובות/חולון/נצרת/באר שבע/אשדוד/עכו.
    outcome: התקבלה / התקבלה בחלקה / נדחתה / נמחקה או סולקה / הסכמה או פשרה. Returns passages with source links."""
    return eng().search(query, k=k, dense=semantic, filters=_filters(office, outcome, decider, issue, year_from, year_to))


@mcp.tool()
def graph_local_search(query: str, k: int = 8, semantic: bool = True, office: str = "", outcome: str = "",
                       year_from: int = 0, year_to: int = 0) -> dict:
    """GraphRAG local search: hybrid search, then expands through the knowledge graph to semantically
    neighbouring decisions and aggregates the issues, laws and topic communities of the hits."""
    return eng().local(query, k=k, dense=semantic, filters=_filters(office, outcome, "", "", year_from, year_to))


@mcp.tool()
def graph_global_search(query: str, k: int = 5, semantic: bool = True) -> dict:
    """GraphRAG global search: ranks topic communities (clusters of related decisions) against a broad
    question and returns their reports: keywords, issues, offices, outcomes and representative decisions."""
    return eng().global_(query, k=k, dense=semantic)


@mcp.tool()
def get_decision(decision_id: str) -> dict:
    """Full extracted text, metadata, tags and similar decisions for one decision id (e.g. 'l-01-58')."""
    return eng().get(decision_id)


@mcp.tool()
def list_topics() -> list:
    """All topic communities with size, keywords and top issues."""
    return [{k: v for k, v in c.items() if k not in ("members", "report")} for c in eng().comms]


if __name__ == "__main__":
    mcp.run()
