"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { getGeminiModel } from "@/lib/gemini-client";

export async function generateQuiz() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const model = await getGeminiModel();

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
    select: {
      industry: true,
      skills: true,
    },
  });

  if (!user) throw new Error("User not found");

  const timestamp = Date.now();
  const randomSeed = Math.random().toString(36).substring(7);
  
  // Create a more explicit prompt that prevents Gemini from abbreviating
  const prompt = `GENERATE EXACTLY 10 INTERVIEW QUESTIONS. DO NOT ABBREVIATE OR SUMMARIZE.

Role: ${user.industry} professional${
    user.skills?.length ? ` specializing in ${user.skills.join(", ")}` : ""
  }

You MUST generate all 10 questions. Each question should have:
- A unique question text (not repeated)
- Exactly 4 unique answer options
- One correct answer that matches an option exactly
- An explanation

Return ONLY this JSON format, with exactly 10 question objects in the array:
{
  "questions": [
    {"question": "Q1 text", "options": ["A", "B", "C", "D"], "correctAnswer": "C", "explanation": "Why C is correct"},
    {"question": "Q2 text", "options": ["A", "B", "C", "D"], "correctAnswer": "D", "explanation": "Why D is correct"},
    {"question": "Q3 text", "options": ["A", "B", "C", "D"], "correctAnswer": "A", "explanation": "Why A is correct"},
    {"question": "Q4 text", "options": ["A", "B", "C", "D"], "correctAnswer": "B", "explanation": "Why B is correct"},
    {"question": "Q5 text", "options": ["A", "B", "C", "D"], "correctAnswer": "C", "explanation": "Why C is correct"},
    {"question": "Q6 text", "options": ["A", "B", "C", "D"], "correctAnswer": "D", "explanation": "Why D is correct"},
    {"question": "Q7 text", "options": ["A", "B", "C", "D"], "correctAnswer": "A", "explanation": "Why A is correct"},
    {"question": "Q8 text", "options": ["A", "B", "C", "D"], "correctAnswer": "B", "explanation": "Why B is correct"},
    {"question": "Q9 text", "options": ["A", "B", "C", "D"], "correctAnswer": "C", "explanation": "Why C is correct"},
    {"question": "Q10 text", "options": ["A", "B", "C", "D"], "correctAnswer": "D", "explanation": "Why D is correct"}
  ]
}

CRITICAL REQUIREMENTS:
1. Return exactly 10 questions in the array
2. NO markdown formatting, NO code blocks, NO explanatory text
3. Start response with { and end with }
4. Each correctAnswer must be the exact text from that question's options
5. All options must be full sentence answers, not just single letters
6. Request ID: ${timestamp}-${randomSeed}`;

  try {
    const result = await model.generateContent(prompt);
    const response = result.response;
    
    if (!response || !response.text) {
      throw new Error("No response from Gemini API");
    }
    
    const text = response.text();
    console.log("Raw API response length:", text.length);
    console.log("Raw API response:", text.substring(0, 1000));
    
    // Extract JSON from response - find the first { and matching }
    let jsonString = text.trim();
    const startIndex = jsonString.indexOf('{');
    
    if (startIndex === -1) {
      throw new Error("No JSON object found in response (no opening brace)");
    }
    
    // Find the matching closing brace
    let braceCount = 0;
    let endIndex = -1;
    for (let i = startIndex; i < jsonString.length; i++) {
      if (jsonString[i] === '{') braceCount++;
      if (jsonString[i] === '}') {
        braceCount--;
        if (braceCount === 0) {
          endIndex = i + 1;
          break;
        }
      }
    }
    
    if (endIndex === -1) {
      throw new Error("No matching closing brace found in JSON");
    }
    
    jsonString = jsonString.substring(startIndex, endIndex);
    
    console.log("Extracted JSON length:", jsonString.length);
    console.log("Extracted JSON preview:", jsonString.substring(0, 500));
    console.log("Extracted JSON end:", jsonString.substring(Math.max(0, jsonString.length - 200)));
    
    let quiz;
    try {
      quiz = JSON.parse(jsonString);
    } catch (parseError) {
      console.error("JSON parse error:", parseError.message);
      console.error("Failed to parse this JSON:", jsonString.substring(0, 500));
      throw new Error(`Invalid JSON response: ${parseError.message}`);
    }

    if (!quiz.questions) {
      throw new Error("Response has no 'questions' property");
    }
    
    if (!Array.isArray(quiz.questions)) {
      throw new Error(`'questions' is not an array, it is: ${typeof quiz.questions}`);
    }
    
    if (quiz.questions.length === 0) {
      throw new Error("Questions array is empty");
    }

    console.log(`Parsed ${quiz.questions.length} questions from API response`);

    // Validate question structure
    quiz.questions.forEach((q, index) => {
      if (!q.question || !q.options || !q.correctAnswer || !q.explanation) {
        console.error(`Question ${index + 1} missing fields:`, q);
        throw new Error(`Question ${index + 1} is missing required fields`);
      }
      if (!Array.isArray(q.options) || q.options.length !== 4) {
        console.error(`Question ${index + 1} options issue:`, {
          isArray: Array.isArray(q.options),
          length: q.options ? q.options.length : 'null',
          options: q.options
        });
        throw new Error(`Question ${index + 1} must have exactly 4 options, got ${q.options?.length || 0}`);
      }
      // Validate that correctAnswer is one of the options
      if (!q.options.includes(q.correctAnswer)) {
        console.error(`Question ${index + 1} answer mismatch:`, {
          correctAnswer: q.correctAnswer,
          options: q.options
        });
        throw new Error(`Question ${index + 1}: correctAnswer "${q.correctAnswer}" is not in the options`);
      }
    });

    // Ensure we have exactly 10 questions
    if (quiz.questions.length !== 10) {
      console.warn(`Expected 10 questions but got ${quiz.questions.length}`);
      if (quiz.questions.length < 1) {
        throw new Error(`Expected at least 1 question but got ${quiz.questions.length}`);
      }
    }

    return quiz.questions;
  } catch (error) {
    console.error("Error generating quiz:", error.message);
    console.error("Full error:", error);
    throw new Error(`Failed to generate quiz questions: ${error.message}`);
  }
}

export async function saveQuizResult(questions, answers, score) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  const questionResults = questions.map((q, index) => ({
    question: q.question,
    answer: q.correctAnswer,
    userAnswer: answers[index],
    isCorrect: q.correctAnswer === answers[index],
    explanation: q.explanation,
  }));

  // Get wrong answers
  const wrongAnswers = questionResults.filter((q) => !q.isCorrect);

  // Only generate improvement tips if there are wrong answers
  let improvementTip = null;
  if (wrongAnswers.length > 0) {
    const wrongQuestionsText = wrongAnswers
      .map(
        (q) =>
          `Question: "${q.question}"\nCorrect Answer: "${q.answer}"\nUser Answer: "${q.userAnswer}"`
      )
      .join("\n\n");

    const improvementPrompt = `
      The user got the following ${user.industry} technical interview questions wrong:

      ${wrongQuestionsText}

      Based on these mistakes, provide a concise, specific improvement tip.
      Focus on the knowledge gaps revealed by these wrong answers.
      Keep the response under 2 sentences and make it encouraging.
      Don't explicitly mention the mistakes, instead focus on what to learn/practice.
    `;

    try {
      const tipResult = await model.generateContent(improvementPrompt);

      improvementTip = tipResult.response.text().trim();
      console.log(improvementTip);
    } catch (error) {
      console.error("Error generating improvement tip:", error);
      // Continue without improvement tip if generation fails
    }
  }

  try {
    const assessment = await db.assessment.create({
      data: {
        userId: user.id,
        quizScore: score,
        questions: questionResults,
        category: "Technical",
        improvementTip,
      },
    });

    return assessment;
  } catch (error) {
    console.error("Error saving quiz result:", error);
    throw new Error("Failed to save quiz result");
  }
}

export async function getAssessments() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  try {
    const assessments = await db.assessment.findMany({
      where: {
        userId: user.id,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return assessments;
  } catch (error) {
    console.error("Error fetching assessments:", error);
    throw new Error("Failed to fetch assessments");
  }
}
