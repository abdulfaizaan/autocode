import logging
import ssl
import time
from typing import Any

import certifi
import httpx2
from google import genai
from google.genai import types

from app.config import settings
from app.schemas import (
    ContentGenerationResponse,
    LeadScoreResponse,
    RewriteGeminiOutput,
    SEOGenerationResponse,
    WebsiteContentResponse,
)

logger = logging.getLogger("autosite.gemini")

MODEL_NAME = settings.GEMINI_MODEL

_client: genai.Client | None = None


def _get_client() -> genai.Client:
    """Lazily initialize the Gemini client so tests/non-AI routes work without an API key."""
    global _client
    if _client is not None:
        return _client

    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is missing from .env")

    ssl_context = ssl.create_default_context(cafile=certifi.where())
    http_client = httpx2.Client(
        verify=ssl_context,
        http2=False,
        limits=httpx2.Limits(max_keepalive_connections=0),
        timeout=30.0,
    )

    _client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(
            httpx_client=http_client,
            retry_options=types.HttpRetryOptions(
                attempts=4,
                initial_delay=0.5,
                max_delay=2.0,
            ),
        ),
    )
    return _client


def _generate_with_retry(contents: str, config: types.GenerateContentConfig, attempts: int = 4):
    """Call Gemini with retries for transient Windows socket/transport resets."""
    client = _get_client()
    last_error = None
    for attempt in range(attempts):
        try:
            return client.models.generate_content(
                model=MODEL_NAME,
                contents=contents,
                config=config,
            )
        except httpx2.TransportError as error:
            last_error = error
            if attempt == attempts - 1:
                raise
            time.sleep(0.5 * (attempt + 1))
    raise last_error


def classify_score(score: int) -> str:
    if score >= 70:
        return "Hot"
    if score >= 40:
        return "Warm"
    return "Cold"


def generate_website_content(business_details: dict):
    prompt = f"""
    You are an expert website content generator.

    Create website content for this business.

    Business name: {business_details['business_name']}
    Description: {business_details['business_description']}
    Category: {business_details['business_category']}
    Target audience: {business_details.get('target_audience') or 'Not specified'}
    Preferred style: {business_details.get('preferred_style') or 'Modern'}

    Generate a tagline and four pages:
    Home, About, Services and Contact.

    Each page should have a title and meaningful content sections.

    Also generate SEO metadata.

    Do not invent phone numbers, addresses, testimonials,
    certifications or other unprovided business facts.
    For missing contact information, use neutral wording
    asking visitors to contact the business.
    """

    response = _generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=WebsiteContentResponse,
            temperature=0.7,
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned an empty response")

    return WebsiteContentResponse.model_validate_json(response.text)


def rewrite_text(
    text: str,
    tone: str,
    length: str,
    instructions: str | None = None,
) -> str:
    length_guidance = {
        "shorter": "Make the rewritten text noticeably more concise and shorter than the original.",
        "similar": "Keep roughly the same length and level of detail as the original.",
        "longer": "Expand slightly with clear, helpful detail while staying focused.",
    }.get(length, "Keep roughly the same length as the original.")

    prompt = f"""
    You are an expert website copywriter.

    Rewrite the following website text according to these settings:
    - Tone: {tone}
    - Length: {length} ({length_guidance})
    - Additional instructions: {instructions or 'None'}

    Rules:
    - Keep the core meaning accurate.
    - Do not invent prices, phone numbers, addresses, statistics, awards, or unverified claims.
    - Return only the rewritten text in the JSON field `rewritten_text` without markdown formatting or quotes around it.

    Original text:
    {text}
    """

    response = _generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=RewriteGeminiOutput,
            temperature=0.7,
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned an empty rewrite response")

    parsed = RewriteGeminiOutput.model_validate_json(response.text)
    rewritten = parsed.rewritten_text.strip()

    if not rewritten:
        raise ValueError("Gemini returned blank rewritten text")

    return rewritten


def generate_seo_content(seo_details: dict) -> SEOGenerationResponse:
    existing_keywords = seo_details.get("existing_keywords") or []
    existing_keywords_str = (
        ", ".join(existing_keywords) if existing_keywords else "None"
    )

    prompt = f"""
    You are an expert technical and on-page SEO specialist.

    Generate SEO metadata, target keywords, and actionable SEO improvement suggestions for this webpage.

    Business name: {seo_details['business_name']}
    Business description: {seo_details['business_description']}
    Page name: {seo_details['page_name']}
    Page content: {seo_details['page_content']}
    Target audience: {seo_details.get('target_audience') or 'Not specified'}
    Existing keywords: {existing_keywords_str}

    Requirements:
    - meta_title: Clear, relevant page title ideally between 45 and 60 characters.
    - meta_description: Compelling summary ideally between 120 and 155 characters.
    - keywords: 5 to 8 relevant search keywords or short phrases tailored to this business and page.
    - suggestions: 3 to 5 specific, actionable SEO recommendations for this page.
    - Do not invent fake ratings, phone numbers, addresses, or awards.
    """

    response = _generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=SEOGenerationResponse,
            temperature=0.6,
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned an empty SEO response")

    return SEOGenerationResponse.model_validate_json(response.text)


def generate_marketing_content(content_details: dict[str, Any]) -> ContentGenerationResponse:
    """Generate structured AI content (hero copy, blog post, FAQ, email, WhatsApp, etc.)."""
    keywords = content_details.get("keywords") or []
    keywords_str = ", ".join(keywords) if keywords else "None"

    prompt = f"""
    You are an expert digital copywriter for modern SaaS and business websites.

    Generate high-converting content with these settings:
    - Content type: {content_details['content_type']}
    - Topic: {content_details['topic']}
    - Business name: {content_details['business_name']}
    - Business description: {content_details.get('business_description') or 'Not provided'}
    - Tone: {content_details.get('tone', 'professional')}
    - Target audience: {content_details.get('target_audience') or 'General audience'}
    - Keywords to incorporate naturally: {keywords_str}
    - Additional instructions: {content_details.get('instructions') or 'None'}

    Rules:
    - Provide a clear `headline`, polished `body`, concise `call_to_action`, and 2 short alternative `variants`.
    - Do not invent prices, phone numbers, addresses, or unverified statistics.
    """

    response = _generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ContentGenerationResponse,
            temperature=0.75,
        ),
    )

    if not response.text:
        raise ValueError("Gemini returned an empty content generation response")

    return ContentGenerationResponse.model_validate_json(response.text)


def _heuristic_lead_score(lead_details: dict[str, Any]) -> LeadScoreResponse:
    """Deterministic fallback lead scorer (0-100) so CRM scoring works reliably offline."""
    score = 20
    factors: list[str] = []

    email = (lead_details.get("email") or "").lower().strip()
    free_domains = {"gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com"}
    domain = email.split("@")[-1] if "@" in email else ""
    if domain and domain not in free_domains:
        score += 20
        factors.append("Business email domain (+20)")
    elif domain:
        score += 5
        factors.append("Valid personal email (+5)")

    if (lead_details.get("company") or "").strip():
        score += 15
        factors.append("Company provided (+15)")

    if (lead_details.get("phone") or "").strip():
        score += 10
        factors.append("Phone number provided (+10)")

    budget = (lead_details.get("budget") or "").strip()
    if budget:
        score += 15
        factors.append(f"Budget disclosed: {budget} (+15)")

    message = (lead_details.get("message") or "").lower()
    if len(message) >= 20:
        score += 5
        factors.append("Detailed inquiry message (+5)")

    high_intent_terms = (
        "urgent",
        "asap",
        "buy",
        "pricing",
        "quote",
        "demo",
        "contract",
        "enterprise",
        "launch",
        "ready",
        "budget",
        "proposal",
        "immediately",
    )
    matched = [term for term in high_intent_terms if term in message]
    if matched:
        bonus = min(15, 5 * len(matched))
        score += bonus
        factors.append(f"High-intent keywords ({', '.join(matched[:3])}) (+{bonus})")

    status = (lead_details.get("status") or "").lower()
    if status == "qualified":
        score += 10
        factors.append("Already marked Qualified (+10)")
    elif status == "converted":
        score = max(score, 90)
        factors.append("Converted customer")

    score = max(0, min(100, score))
    classification = classify_score(score)

    if classification == "Hot":
        action = "Assign to sales immediately and send follow-up email + WhatsApp within 15 minutes."
    elif classification == "Warm":
        action = "Send a personalized follow-up email with case studies and schedule a discovery call."
    else:
        action = "Add to automated nurturing email sequence and re-score on next engagement."

    reason = "; ".join(factors) if factors else "Baseline score from limited contact information."
    return LeadScoreResponse(
        score=score,
        classification=classification,  # type: ignore[arg-type]
        reason=reason,
        recommended_action=action,
        factors=factors,
        engine="heuristic",
    )


def score_lead_with_ai(lead_details: dict[str, Any], prefer_ai: bool = True) -> LeadScoreResponse:
    """Score a lead from 0-100 and classify as Hot / Warm / Cold using Gemini with heuristic fallback."""
    if prefer_ai and settings.GEMINI_API_KEY:
        prompt = f"""
        You are an expert B2B/SMB CRM lead scoring analyst.

        Score this sales lead from 0 to 100 based on buying intent, contact completeness, company fit, budget, and urgency.
        Classify as:
        - Hot (70-100)
        - Warm (40-69)
        - Cold (0-39)

        Lead details:
        - Name: {lead_details.get('name')}
        - Email: {lead_details.get('email')}
        - Phone: {lead_details.get('phone') or 'Not provided'}
        - Company: {lead_details.get('company') or 'Not provided'}
        - Source: {lead_details.get('source') or 'website'}
        - Budget: {lead_details.get('budget') or 'Not provided'}
        - Status: {lead_details.get('status') or 'New'}
        - Message: {lead_details.get('message') or 'No message'}

        Provide a concise reason, recommended_action, and 3-5 short scoring factors.
        """
        try:
            response = _generate_with_retry(
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=LeadScoreResponse,
                    temperature=0.2,
                ),
                attempts=2,
            )
            if response.text:
                parsed = LeadScoreResponse.model_validate_json(response.text)
                score = max(0, min(100, parsed.score))
                return LeadScoreResponse(
                    score=score,
                    classification=classify_score(score),  # type: ignore[arg-type]
                    reason=parsed.reason,
                    recommended_action=parsed.recommended_action,
                    factors=parsed.factors,
                    engine="gemini",
                )
        except Exception as exc:
            logger.warning("Gemini lead scoring failed (%s); using heuristic scorer.", exc)

    return _heuristic_lead_score(lead_details)
