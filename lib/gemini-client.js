import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// List of models to try in order - expanded list
const MODELS_TO_TRY = [
  "gemini-2.0-flash",
  "gemini-2.0-flash-exp",
  "gemini-1.5-pro",
  "gemini-1.5-pro-latest",
  "gemini-1.5-flash",
  "gemini-1.5-flash-latest",
  "gemini-1.0-pro",
  "gemini-1.0-pro-vision",
  "gemini-pro",
  "gemini-pro-vision",
];

let cachedModel = null;
let modelTestInProgress = false;
let testedModels = new Set();
let isDevMode = false;

// Mock response for development mode
function createMockResponse(content) {
  return {
    response: {
      text: () => content,
    },
  };
}

// Mock model object
const mockModel = {
  generateContent: async (prompt) => {
    // Return mock content based on what's being requested
    const promptText =
      typeof prompt === "string"
        ? prompt
        : JSON.stringify(prompt).substring(0, 200);

    if (promptText.includes("interview") || promptText.includes("questions")) {
      return createMockResponse(
        JSON.stringify({
          questions: [
            {
              question: "What is your experience with software development?",
              options: [
                "Less than 1 year",
                "1-3 years",
                "3-5 years",
                "More than 5 years",
              ],
              correctAnswer: "3-5 years",
              explanation: "Experience is typically measured in years in the industry.",
            },
            {
              question: "Which of the following is a core principle of object-oriented programming?",
              options: [
                "Inheritance",
                "Functional composition",
                "Procedural flow",
                "Linear execution",
              ],
              correctAnswer: "Inheritance",
              explanation: "Inheritance is a fundamental OOP principle along with encapsulation and polymorphism.",
            },
            {
              question: "What is the time complexity of binary search?",
              options: [
                "O(n)",
                "O(n log n)",
                "O(log n)",
                "O(n²)",
              ],
              correctAnswer: "O(log n)",
              explanation: "Binary search divides the search space in half each time, resulting in logarithmic time complexity.",
            },
            {
              question: "In database design, what does normalization help prevent?",
              options: [
                "Query optimization",
                "Data redundancy",
                "Index creation",
                "Table relationships",
              ],
              correctAnswer: "Data redundancy",
              explanation: "Normalization organizes data to minimize redundancy and improve data integrity.",
            },
            {
              question: "What is the primary purpose of unit testing?",
              options: [
                "To ensure the entire application works together",
                "To test individual components or functions",
                "To deploy code to production",
                "To document the API",
              ],
              correctAnswer: "To test individual components or functions",
              explanation: "Unit tests focus on testing small, isolated units of code for correctness.",
            },
            {
              question: "Which design pattern is used to create objects without specifying their exact classes?",
              options: [
                "Observer Pattern",
                "Factory Pattern",
                "Singleton Pattern",
                "Decorator Pattern",
              ],
              correctAnswer: "Factory Pattern",
              explanation: "The Factory Pattern provides an interface for creating objects without specifying their concrete classes.",
            },
            {
              question: "What does SOLID stand for in software design?",
              options: [
                "Structured, Organized, Logic, Integration, Development",
                "Single Responsibility, Open/Closed, Liskov, Interface Segregation, Dependency Inversion",
                "Simple, Object-oriented, Logical, Integrated, Designed",
                "Software, Optimization, Libraries, Infrastructure, Deployment",
              ],
              correctAnswer: "Single Responsibility, Open/Closed, Liskov, Interface Segregation, Dependency Inversion",
              explanation: "SOLID is a set of five design principles for writing maintainable and scalable software.",
            },
            {
              question: "In REST API design, which HTTP method is typically used to update a resource?",
              options: [
                "GET",
                "POST",
                "PUT",
                "DELETE",
              ],
              correctAnswer: "PUT",
              explanation: "PUT is used for updating an existing resource, while POST is used for creating a new resource.",
            },
            {
              question: "What is the main advantage of using caching in application development?",
              options: [
                "Reducing code complexity",
                "Improving performance and reducing database load",
                "Enhancing security",
                "Improving code readability",
              ],
              correctAnswer: "Improving performance and reducing database load",
              explanation: "Caching stores frequently accessed data in fast-access memory, reducing latency and database strain.",
            },
            {
              question: "Which of the following best describes the Model-View-Controller (MVC) pattern?",
              options: [
                "A pattern where all logic is in the model",
                "A separation of concerns dividing an application into three components",
                "A method for database optimization",
                "A framework for API design",
              ],
              correctAnswer: "A separation of concerns dividing an application into three components",
              explanation: "MVC separates an application into Model (data), View (presentation), and Controller (logic).",
            },
          ],
        })
      );
    } else if (promptText.includes("industry") || promptText.includes("salary")) {
      return createMockResponse(
        JSON.stringify({
          salaryRanges: [
            {
              role: "Software Engineer",
              min: 80000,
              max: 150000,
              median: 115000,
              location: "USA",
            },
          ],
          growthRate: 0.08,
          demandLevel: "High",
          topSkills: ["JavaScript", "React", "Node.js", "Python"],
          marketOutlook: "Positive",
          keyTrends: [
            "AI Integration",
            "Cloud Computing",
            "DevOps",
            "Microservices",
          ],
          recommendedSkills: [
            "Machine Learning",
            "Cloud Platforms",
            "Containerization",
          ],
        })
      );
    } else if (promptText.includes("cover letter")) {
      return createMockResponse(
        "Dear Hiring Manager,\n\nI am writing to express my strong interest in the position at your organization. With my extensive experience and proven track record, I am confident I would be a valuable addition to your team.\n\nBest regards"
      );
    } else {
      return createMockResponse(
        "This is a mock response for development mode. Please configure a valid GEMINI_API_KEY in your .env file to use real AI features."
      );
    }
  },
};

export async function getGeminiModel() {
  // Return cached model if available
  if (cachedModel) {
    console.log(`Using cached model`);
    return cachedModel;
  }

  // Prevent multiple simultaneous tests
  if (modelTestInProgress) {
    console.log(`Model test already in progress, waiting...`);
    let attempts = 0;
    while (!cachedModel && attempts < 100) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      attempts++;
    }
    if (cachedModel) {
      console.log(`Model test completed, returning cached model`);
      return cachedModel;
    }
  }

  modelTestInProgress = true;

  try {
    // Try each model in order with timeout
    for (const modelName of MODELS_TO_TRY) {
      if (testedModels.has(modelName)) {
        continue;
      }

      testedModels.add(modelName);

      try {
        const model = genAI.getGenerativeModel({ model: modelName });
        console.log(`Testing model: ${modelName}`);

        // Create timeout promise
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("Model test timeout")),
            5000 // 5 second timeout
          )
        );

        // Try to use the model with timeout
        const testPromise = model.generateContent({
          contents: [
            {
              role: "user",
              parts: [{ text: "ok" }],
            },
          ],
        });

        const response = await Promise.race([testPromise, timeoutPromise]);

        if (response && response.response && response.response.text()) {
          console.log(`✓ Successfully using model: ${modelName}`);
          cachedModel = model;
          modelTestInProgress = false;
          return model;
        }
      } catch (error) {
        const errorMsg = error?.message || "Unknown error";
        // Silently skip model test failures
        continue;
      }
    }

    // If no model works, use mock mode for development
    console.warn(
      "⚠️ No Gemini models available. Using mock mode for development."
    );
    console.warn(
      "To use real AI features, add a valid GEMINI_API_KEY to your .env file."
    );
    isDevMode = true;
    cachedModel = mockModel;
    modelTestInProgress = false;
    return mockModel;
  } finally {
    modelTestInProgress = false;
  }
}

export { genAI };
